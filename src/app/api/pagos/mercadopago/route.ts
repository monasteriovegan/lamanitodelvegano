import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { createPaymentLink } from '@/lib/payments/payment-link';
import { recordCheckoutStage } from '@/lib/checkout/tracing';

/**
 * Crea o reutiliza una preferencia usando únicamente un pedido real ya
 * validado. El monto se lee server-side desde la base canónica.
 */
export async function POST(req: NextRequest) {
  const { pedidoId } = await req.json().catch(() => ({}));
  if (!pedidoId) return NextResponse.json({ error: 'Falta pedidoId.' }, { status: 400 });

  try {
    const db = createSupabaseServiceClient();
    const { data: order } = await db.from('pedidos').select('business_unit_id').eq('id', Number(pedidoId)).maybeSingle();
    const result = await createPaymentLink(db, {
      pedidoId,
      provider: 'mercadopago',
      origin: req.headers.get('origin'),
    });
    if (order?.business_unit_id) {
      await recordCheckoutStage(db, {
        businessUnitId: order.business_unit_id,
        stage: 'payment_link_created',
        eventId: `payment_link_created:${pedidoId}:${result.url}`,
        orderId: Number(pedidoId),
        metadata: { reused: Boolean(result.reused) },
      });
    }
    return NextResponse.json({ init_point: result.url, reused: Boolean(result.reused) });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'mercadopago_link_failed';
    console.error('mercadopago_link_failed', { detail });
    try {
      const db = createSupabaseServiceClient();
      const { data: order } = await db.from('pedidos').select('business_unit_id').eq('id', Number(pedidoId)).maybeSingle();
      if (order?.business_unit_id) {
        await recordCheckoutStage(db, {
          businessUnitId: order.business_unit_id,
          stage: 'payment_link_failed',
          eventId: `payment_link_failed:${pedidoId}:${detail}`,
          orderId: Number(pedidoId),
          outcome: 'failed',
          metadata: { reason: detail },
        });
      }
    } catch (traceError) {
      console.error('payment_link_failure_trace_failed', { reason: traceError instanceof Error ? traceError.message : 'unknown' });
    }
    if (detail === 'order_not_found') return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 });
    if (detail === 'payment_already_paid') return NextResponse.json({ error: 'Este pedido ya está pagado.' }, { status: 409 });
    if (detail.startsWith('payment_order_ineligible:')) {
      return NextResponse.json({ error: 'Este pedido ya no está habilitado para pago. Contáctanos para reprogramarlo.' }, { status: 409 });
    }
    if (detail === 'payment_method_mismatch') return NextResponse.json({ error: 'El pedido no usa Mercado Pago.' }, { status: 409 });
    if (detail === 'mercadopago_not_configured') return NextResponse.json({ error: 'Mercado Pago no está configurado.' }, { status: 503 });
    return NextResponse.json({ error: 'Error al crear la preferencia de pago.' }, { status: 502 });
  }
}
