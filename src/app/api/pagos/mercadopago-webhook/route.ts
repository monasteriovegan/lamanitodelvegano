import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { OrderRepository } from '@/lib/repositories/orders-repository';
import { notifyOrderTransitions } from '@/lib/orders/order-notifications';
import { notifyOrderPaid } from '@/lib/notifications/order-paid';
import { getOrderPaymentEligibility } from '@/lib/payments/order-payment-eligibility';
import {
  getMercadoPagoPayment,
  mapMercadoPagoPaymentStatus,
  mercadoPagoWebhookSecret,
  resolveMercadoPagoAccessToken,
  validateMercadoPagoWebhookSignature,
} from '@/lib/payments/mercadopago';
import { sendPaidPurchaseToMeta } from '@/lib/meta/conversions-api';
import { recordCheckoutStage } from '@/lib/checkout/tracing';

async function markCartRecoveredForPaidOrder(db: ReturnType<typeof createSupabaseServiceClient>, orderId: number) {
  const timestamp = new Date().toISOString();
  const first = await db.from('carritos_abandonados').update({
    recuperado: true,
    recovered_at: timestamp,
    recovery_claim_token: null,
    recovery_claimed_at: null,
    last_contact_error: null,
  }).eq('order_id', orderId).eq('recuperado', false);
  if (first.error && /recovered_at|recovery_claim_token|last_contact_error/i.test(first.error.message)) {
    const fallback = await db.from('carritos_abandonados').update({ recuperado: true }).eq('order_id', orderId).eq('recuperado', false);
    if (fallback.error) throw fallback.error;
  } else if (first.error) {
    throw first.error;
  }
}

function eventDataId(req: NextRequest, body: any) {
  return String(
    req.nextUrl.searchParams.get('data.id')
    || req.nextUrl.searchParams.get('id')
    || body?.data?.id
    || body?.id
    || '',
  ).trim();
}

function eventType(req: NextRequest, body: any) {
  return String(req.nextUrl.searchParams.get('type') || req.nextUrl.searchParams.get('topic') || body?.type || '').toLowerCase();
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const paymentId = eventDataId(req, body);
  const type = eventType(req, body);

  if (!paymentId || (type && type !== 'payment')) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const secret = mercadoPagoWebhookSecret();
  if (!secret) {
    return NextResponse.json({ error: 'mercadopago_webhook_secret_not_configured' }, { status: 503 });
  }
  if (!validateMercadoPagoWebhookSignature({
    signature: req.headers.get('x-signature'),
    requestId: req.headers.get('x-request-id'),
    dataId: paymentId,
    secret,
  })) {
    return NextResponse.json({ error: 'invalid_signature' }, { status: 401 });
  }

  const db = createSupabaseServiceClient();
  const token = await resolveMercadoPagoAccessToken(db);
  if (!token) return NextResponse.json({ error: 'mercadopago_not_configured' }, { status: 503 });

  try {
    const payment = await getMercadoPagoPayment(token, paymentId);
    const pedidoId = Number(payment?.external_reference);
    if (!Number.isInteger(pedidoId) || pedidoId <= 0) return NextResponse.json({ ok: true, ignored: true });

    const { data: pedido, error: orderError } = await db.from('pedidos')
      .select('id,business_unit_id,total,currency,metodopago,payment_status,estado,fecha_entrega,admin_notes')
      .eq('id', pedidoId)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!pedido || String(pedido.metodopago || '').toLowerCase() !== 'mercadopago') {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const expectedAmount = Number(pedido.total || 0);
    const paidAmount = Number(payment?.transaction_amount || 0);
    const expectedCurrency = String(pedido.currency || 'CLP').toUpperCase();
    const paidCurrency = String(payment?.currency_id || '').toUpperCase();
    if (!Number.isFinite(paidAmount) || Math.abs(expectedAmount - paidAmount) > 0.01 || paidCurrency !== expectedCurrency) {
      console.error('mercadopago_payment_mismatch', { pedidoId, paymentId });
      return NextResponse.json({ error: 'payment_mismatch' }, { status: 409 });
    }

    const nextPaymentStatus = mapMercadoPagoPaymentStatus(payment?.status);
    const currentPaymentStatus = String(pedido.payment_status || 'pending');
    const eligibility = await getOrderPaymentEligibility(db, pedido);

    // An approved provider payment may arrive after an operator cancelled the
    // order or after its delivery date was globally blocked. The money really
    // moved, so we record payment_status=paid, but NEVER resurrect the
    // operational order, never emit Purchase to Meta, and place it in the
    // reconciliation queue for review/refund.
    if (nextPaymentStatus === 'paid' && !eligibility.eligible) {
      if (currentPaymentStatus !== 'paid') {
        const reason = eligibility.reason;
        const note = `[PAGO MERCADO PAGO RECIBIDO CON PEDIDO NO ELEGIBLE: ${reason}. Revisar y gestionar devolución/reprogramación.]`;
        const adminNotes = [String(pedido.admin_notes || '').trim(), note].filter(Boolean).join(' ');
        const { data: updatedOrder, error: updateError } = await db.from('pedidos')
          .update({
            payment_status: 'paid',
            admin_notes: adminNotes,
            updated_at: new Date().toISOString(),
          })
          .eq('id', pedidoId)
          .eq('payment_status', currentPaymentStatus)
          .select('id')
          .maybeSingle();
        if (updateError) throw updateError;

        if (updatedOrder) {
          await db.from('order_status_history').insert({
            pedido_id: pedidoId,
            old_status: String(pedido.estado || 'Pendiente'),
            new_status: String(pedido.estado || 'Pendiente'),
            payment_status: 'paid',
            notes: `Mercado Pago approved · payment ${paymentId} · reconciliation ${reason}`,
          });
          await db.from('payment_reconciliation_queue').insert({
            business_unit_id: pedido.business_unit_id,
            amount: Math.round(paidAmount),
            bank: 'Mercado Pago',
            evidence: { provider: 'mercadopago', payment_id: paymentId, reason, provider_status: payment?.status || null },
            status: 'linked',
            linked_order_id: pedidoId,
            notes: `Pago aprobado para pedido no elegible (${reason}). No se reactivó el pedido ni se envió Purchase a Meta; requiere devolución o reprogramación manual.`,
          });
        }
      }
      await markCartRecoveredForPaidOrder(db, pedidoId);
      await recordCheckoutStage(db, {
        businessUnitId: pedido.business_unit_id,
        stage: 'payment_confirmed',
        eventId: `payment_confirmed:${pedidoId}:${paymentId}`,
        orderId: pedidoId,
        outcome: 'ok',
        metadata: { reconciliation_required: true, provider_status: payment?.status || null },
      });
      return NextResponse.json({ ok: true, reconciliation_required: true, reason: eligibility.reason });
    }

    const effectiveStatus = currentPaymentStatus === 'paid' && (nextPaymentStatus === 'pending' || nextPaymentStatus === 'failed')
      ? 'paid'
      : nextPaymentStatus;

    if (effectiveStatus !== currentPaymentStatus) {
      const repo = new OrderRepository(db);
      const beforeOrder = await repo.getById(pedidoId);
      const update: Record<string, any> = {
        payment_status: effectiveStatus,
        updated_at: new Date().toISOString(),
      };
      if (effectiveStatus === 'paid') update.estado = 'Pagado';

      // Compare-and-set: solo la entrega que aún ve el estado anterior gana la transición.
      const { data: updatedOrder, error: updateError } = await db.from('pedidos')
        .update(update)
        .eq('id', pedidoId)
        .eq('payment_status', currentPaymentStatus)
        .select('id')
        .maybeSingle();
      if (updateError) throw updateError;

      if (updatedOrder) {
        await db.from('order_status_history').insert({
          pedido_id: pedidoId,
          old_status: String(pedido.estado || 'Pendiente'),
          new_status: effectiveStatus === 'paid' ? 'Pagado' : String(pedido.estado || 'Pendiente'),
          payment_status: effectiveStatus,
          notes: `Mercado Pago ${String(payment?.status || 'unknown')} · payment ${paymentId}`,
        });

        let afterOrder = null;
        try {
          afterOrder = await repo.getById(pedidoId);
        } catch (reloadError) {
          console.error('mercadopago_order_reload_failed', {
            pedidoId,
            reason: reloadError instanceof Error ? reloadError.message : 'unknown',
          });
        }

        if (beforeOrder && afterOrder) {
          try {
            await notifyOrderTransitions(db, beforeOrder, afterOrder);
          } catch (notificationError) {
            console.error('mercadopago_customer_notification_failed', {
              pedidoId,
              reason: notificationError instanceof Error ? notificationError.message : 'unknown',
            });
          }
        }

        if (effectiveStatus === 'paid' && afterOrder) {
          try {
            await notifyOrderPaid(db, afterOrder);
          } catch (pushError) {
            // Push es best-effort: nunca puede revertir el pedido ni romper el webhook.
            console.error('mercadopago_admin_push_failed', {
              pedidoId,
              reason: pushError instanceof Error ? pushError.message : 'unknown',
            });
          }
        }
      }
    }

    const stage = effectiveStatus === 'paid'
      ? 'payment_confirmed'
      : effectiveStatus === 'pending'
        ? 'payment_pending'
        : 'payment_rejected';
    await recordCheckoutStage(db, {
      businessUnitId: pedido.business_unit_id,
      stage,
      eventId: `payment:${stage}:${pedidoId}:${paymentId}`,
      orderId: pedidoId,
      outcome: effectiveStatus === 'paid' ? 'ok' : effectiveStatus === 'pending' ? 'pending' : 'rejected',
      metadata: { provider_status: payment?.status || null, payment_id: paymentId },
    });

    if (effectiveStatus === 'paid') await markCartRecoveredForPaidOrder(db, pedidoId);

    // Se conserva el Purchase CAPI existente. Su propia idempotencia usa purchase_<orderId>.
    if (effectiveStatus === 'paid') {
      await sendPaidPurchaseToMeta(db, pedidoId);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('mercadopago_webhook_failed', {
      paymentId,
      detail: error instanceof Error ? error.message : 'unknown',
    });
    return NextResponse.json({ error: 'verification_failed' }, { status: 502 });
  }
}
