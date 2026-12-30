import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { validRecoverySignature } from '@/lib/cart/recovery';
import { signCheckoutPayment } from '@/lib/payments/checkout-payment-token';
import { getOrderPaymentEligibility } from '@/lib/payments/order-payment-eligibility';
import { activeDeliveryDates } from '@/lib/pricing/fechas';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const cartId = req.nextUrl.searchParams.get('id') || '';
  const signature = req.nextUrl.searchParams.get('sig') || '';
  const expires = Number(req.nextUrl.searchParams.get('exp'));
  if (!cartId || !signature || !validRecoverySignature(cartId, expires, signature)) {
    return NextResponse.json({ error: 'Este enlace ya no es válido.' }, { status: 400 });
  }
  const db = createSupabaseServiceClient();
  const { data: cart, error } = await db.from('carritos_abandonados')
    .select('items,recuperado,order_id,business_unit_id,customer_id,email')
    .eq('id', cartId)
    .maybeSingle();
  if (error || !cart || cart.recuperado || !Array.isArray(cart.items)) {
    return NextResponse.json({ error: 'El carrito ya no está disponible.' }, { status: 404 });
  }
  if (cart.order_id) {
    // A signed recovery link for a pending order resumes that same order, not a
    // second cart checkout. Never expose address, phone or other customer data.
    const { data: order, error: orderError } = await db.from('pedidos')
      .select('id,business_unit_id,customer_id,customer_email,total,payment_status,metodopago,fecha_entrega,fulfillment_method,estado,external_token')
      .eq('id', cart.order_id).eq('business_unit_id', cart.business_unit_id).maybeSingle();
    const sameCustomer = order && (Boolean(cart.customer_id) && cart.customer_id === order.customer_id
      || Boolean(cart.email) && String(cart.email).trim().toLowerCase() === String(order.customer_email || '').trim().toLowerCase());
    if (orderError || !order || !sameCustomer || order.metodopago !== 'mercadopago'
      || !['pending','failed'].includes(String(order.payment_status))
      || !order.fulfillment_method || !activeDeliveryDates().includes(String(order.fecha_entrega))
      || !(await getOrderPaymentEligibility(db, order)).eligible) {
      return NextResponse.json({ error: 'Tu pedido ya no está disponible para pago. Escríbenos y te ayudamos.' }, { status: 409 });
    }
    const amount = Number(order.total);
    let paymentToken: string;
    try { paymentToken = signCheckoutPayment(String(order.id), amount); }
    catch { return NextResponse.json({ error: 'No pudimos abrir la sesión de pago.' }, { status: 503 }); }
    return NextResponse.json({ paymentSession: { id: String(order.id), amount, paymentToken, date: order.fecha_entrega,
      hostedOnly: String(order.external_token || '').startsWith('mp_pref:'),
      statusOnly: Boolean(order.external_token && !String(order.external_token).startsWith('mp_pref:')) } }, { headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json({ items: cart.items }, { headers: { 'Cache-Control': 'no-store' } });
}
