import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/** A cart is recovered only after a confirmed paid order matches its contact. */
export async function markRecoveredCartsForPaidOrder(db: SupabaseClient, orderId: number) {
  const { data: order, error } = await db.from('pedidos')
    .select('id,customer_email,telefono,payment_status')
    .eq('id', orderId)
    .maybeSingle();
  if (error || !order || order.payment_status !== 'paid') return { recovered: 0 };

  const ids = new Set<string>();
  if (order.customer_email) {
    const { data } = await db.from('carritos_abandonados').select('id').eq('email', order.customer_email).eq('recuperado', false).gte('created_at', new Date(Date.now() - 7 * 86400000).toISOString()).limit(20);
    for (const row of data || []) ids.add(row.id);
  }
  if (order.telefono) {
    const { data } = await db.from('carritos_abandonados').select('id').eq('telefono', order.telefono).eq('recuperado', false).gte('created_at', new Date(Date.now() - 7 * 86400000).toISOString()).limit(20);
    for (const row of data || []) ids.add(row.id);
  }
  let recovered = 0;
  for (const cartId of ids) {
    const { error: updateError } = await db.from('carritos_abandonados').update({ recuperado: true, recovered_at: new Date().toISOString(), order_id: orderId }).eq('id', cartId).eq('recuperado', false);
    if (!updateError) recovered++;
  }
  return { recovered };
}
