import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { getOrderPaymentEligibility } from '@/lib/payments/order-payment-eligibility';
import { resolveMercadoPagoAccessToken } from '@/lib/payments/mercadopago';

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {};
}

function cleanString(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export async function POST(req: NextRequest) {
  const body = asRecord(await req.json().catch(() => ({})));
  const pedidoId = Number(body?.pedidoId);
  const cardData = asRecord(body.cardData);

  if (!Number.isInteger(pedidoId) || pedidoId <= 0 || !Object.keys(cardData).length) {
    return NextResponse.json({ error: 'Datos de pago incompletos.' }, { status: 400 });
  }

  const tokenizedCard = cleanString(cardData.token);
  const paymentMethodId = cleanString(cardData.payment_method_id);
  const installments = Number(cardData.installments || 1);
  if (!tokenizedCard || !paymentMethodId || !Number.isInteger(installments) || installments < 1) {
    return NextResponse.json({ error: 'Completa los datos de la tarjeta.' }, { status: 400 });
  }

  try {
    const db = createSupabaseServiceClient();
    const { data: pedido, error: orderError } = await db
      .from('pedidos')
      .select('id,business_unit_id,nombre_cliente,telefono,customer_email,total,currency,payment_status,metodopago,fecha_entrega,estado')
      .eq('id', pedidoId)
      .maybeSingle();

    if (orderError) throw orderError;
    if (!pedido) return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 });
    if (String(pedido.metodopago || '').toLowerCase() !== 'mercadopago') {
      return NextResponse.json({ error: 'El pedido no usa Mercado Pago.' }, { status: 409 });
    }
    if (String(pedido.payment_status || 'pending') === 'paid') {
      return NextResponse.json({ error: 'Este pedido ya está pagado.' }, { status: 409 });
    }

    const eligibility = await getOrderPaymentEligibility(db, pedido);
    if (!eligibility.eligible) {
      return NextResponse.json({ error: 'Este pedido ya no está habilitado para pago. Contáctanos para reprogramarlo.' }, { status: 409 });
    }

    const accessToken = await resolveMercadoPagoAccessToken(db);
    if (!accessToken) return NextResponse.json({ error: 'Mercado Pago no está configurado.' }, { status: 503 });

    const payer = asRecord(cardData.payer);
    const payerEmail = cleanString(payer.email) || cleanString(pedido.customer_email);
    if (!payerEmail) {
      return NextResponse.json({ error: 'Ingresa un correo electrónico para continuar.' }, { status: 400 });
    }

    const origin = req.headers.get('origin') || new URL(req.url).origin;
    const amount = Math.round(Number(pedido.total || 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'El total del pedido no es válido.' }, { status: 409 });
    }

    const response = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': `pedido-${pedidoId}-card-${createHash('sha256').update(`${pedidoId}:${tokenizedCard}`).digest('hex')}`,
      },
      body: JSON.stringify({
        transaction_amount: amount,
        token: tokenizedCard,
        description: `Pedido ${pedidoId} - La Manito del Vegano`,
        installments,
        payment_method_id: paymentMethodId,
        issuer_id: cardData.issuer_id ? String(cardData.issuer_id) : undefined,
        payer: {
          email: payerEmail,
          identification: payer.identification || undefined,
        },
        external_reference: String(pedidoId),
        notification_url: `${origin}/api/pagos/mercadopago-webhook`,
      }),
    });

    const payment = await response.json().catch(() => ({} as JsonRecord));
    if (!response.ok) {
      console.error('mercadopago_card_payment_failed', {
        pedidoId,
        status: response.status,
        statusDetail: payment?.status_detail || null,
        message: payment?.message || null,
      });
      return NextResponse.json({ error: 'Mercado Pago no pudo validar la tarjeta. Revisa los datos e inténtalo nuevamente.' }, { status: 502 });
    }

    const status = cleanString(payment?.status).toLowerCase();
    if (status === 'rejected') {
      return NextResponse.json({ error: 'El pago fue rechazado por Mercado Pago. Puedes intentar con otra tarjeta.', status, statusDetail: payment?.status_detail || null }, { status: 402 });
    }

    return NextResponse.json({
      ok: true,
      pedidoId,
      paymentId: payment?.id ? String(payment.id) : null,
      status,
      statusDetail: payment?.status_detail || null,
    }, { status: status === 'approved' ? 200 : 202 });
  } catch (error) {
    console.error('mercadopago_card_payment_route_failed', {
      pedidoId,
      detail: error instanceof Error ? error.message : 'unknown',
    });
    return NextResponse.json({ error: 'No se pudo procesar el pago con Mercado Pago.' }, { status: 502 });
  }
}
