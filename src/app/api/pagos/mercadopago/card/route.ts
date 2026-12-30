import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { getOrderPaymentEligibility } from '@/lib/payments/order-payment-eligibility';
import { resolveMercadoPagoAccessToken } from '@/lib/payments/mercadopago';
import { cardAttemptKey, validCheckoutPayment } from '@/lib/payments/checkout-payment-token';
import { assertExternalSideEffectsAllowed } from '@/lib/runtime/preview-safety';
import { activeDeliveryDates } from '@/lib/pricing/fechas';
import { runtimeSiteUrl } from '@/lib/site-url';

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function str(value: unknown) { return typeof value === 'string' ? value.trim() : ''; }
function fail(error: string, status: number) { return NextResponse.json({ error }, { status }); }

export async function POST(req: NextRequest) {
  const body = record(await req.json().catch(() => ({})));
  const pedidoId = Number(body.pedidoId);
  const card = record(body.cardData);
  const token = str(card.token);
  const method = str(card.payment_method_id);
  const installments = Number(card.installments);
  if (!Number.isSafeInteger(pedidoId) || pedidoId <= 0 || !token || !method || !Number.isInteger(installments) || installments < 1 || installments > 48) {
    return fail('Completa los datos de la tarjeta.', 400);
  }

  try {
    // Never contact a live payment processor in a preview.
    assertExternalSideEffectsAllowed('payment');
    const db = createSupabaseServiceClient();
    const { data: order, error: orderError } = await db.from('pedidos')
      .select('id,business_unit_id,total,currency,customer_email,payment_status,metodopago,fecha_entrega,fulfillment_method,estado,external_token')
      .eq('id', pedidoId).maybeSingle();
    if (orderError) throw orderError;
    const amount = Number(order?.total);
    if (!order || !validCheckoutPayment(String(pedidoId), amount, body.paymentToken)) {
      return fail('La sesión de pago venció o no es válida. Vuelve al checkout.', 403);
    }
    if (order.metodopago !== 'mercadopago' || !['pending','failed'].includes(String(order.payment_status)) || !order.fulfillment_method
      || !activeDeliveryDates().includes(String(order.fecha_entrega)) || String(order.currency || 'CLP').toUpperCase() !== 'CLP') {
      return fail('Este pedido no está disponible para un nuevo pago.', 409);
    }
    if (!(await getOrderPaymentEligibility(db, order)).eligible) return fail('Este pedido ya no está habilitado para pago.', 409);
    const accessToken = await resolveMercadoPagoAccessToken(db);
    if (!accessToken) return fail('Mercado Pago no está configurado.', 503);
    const payer = record(card.payer);
    const email = str(payer.email) || str(order.customer_email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Ingresa un correo válido para pagar con tarjeta.', 400);

    // Claim a single active payment path. Same card token uses the same provider
    // idempotency key; a different token or hosted preference cannot run concurrently.
    const key = cardAttemptKey(pedidoId, token);
    const claim = `mp_card:${key}`;
    if (order.external_token !== claim) {
      if (order.external_token) return fail('Ya hay un pago iniciado. Revisa el estado del pedido antes de volver a pagar.', 409);
      const { data: claimed, error } = await db.from('pedidos').update({ external_token: claim })
        .eq('id', pedidoId).is('external_token', null).in('payment_status', ['pending','failed']).select('id').maybeSingle();
      if (error) throw error;
      if (!claimed) return fail('Ya hay un pago iniciado. Revisa el estado del pedido.', 409);
    }

    const response = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': key },
      body: JSON.stringify({
        transaction_amount: amount,
        token,
        payment_method_id: method,
        installments,
        issuer_id: card.issuer_id ? String(card.issuer_id) : undefined,
        description: `Pedido ${pedidoId} - La Manito del Vegano`,
        payer: { email, identification: payer.identification || undefined },
        external_reference: String(pedidoId),
        notification_url: `${runtimeSiteUrl()}/api/pagos/mercadopago-webhook`,
      }),
      cache: 'no-store',
    });
    const payment = record(await response.json().catch(() => ({})));
    const status = str(payment.status).toLowerCase();
    const matchesOrder = Boolean(payment.id) && String(payment.external_reference) === String(pedidoId)
      && Number(payment.transaction_amount) === amount && String(payment.currency_id) === 'CLP';
    if (response.ok && matchesOrder && (status === 'rejected' || status === 'cancelled')) {
      // A verified rejection is safe to retry with another token. On network/5xx
      // or any uncertain result, keep the claim, so we cannot charge twice.
      await db.from('pedidos').update({ external_token: null }).eq('id', pedidoId).eq('external_token', claim).neq('payment_status', 'paid');
      return fail('Mercado Pago rechazó el pago. Puedes intentar otra tarjeta.', 402);
    }
    if (!response.ok || !matchesOrder || !['approved','pending','in_process','authorized','in_mediation'].includes(status)) {
      console.error('mercadopago_card_confirmation_uncertain', { pedidoId, status: response.status });
      return fail('No pudimos confirmar el pago. Revisa el estado de tu pedido antes de reintentar para evitar un doble cobro.', 502);
    }
    // The signed provider webhook remains the only source of paid status and Purchase.
    return NextResponse.json({ ok: true, status, pedidoId }, { status: status === 'approved' ? 200 : 202 });
  } catch (error) {
    console.error('mercadopago_card_route_failed', { pedidoId, detail: error instanceof Error ? error.message : 'unknown' });
    return fail('No se pudo confirmar el pago. Revisa tu pedido antes de reintentar.', 502);
  }
}
