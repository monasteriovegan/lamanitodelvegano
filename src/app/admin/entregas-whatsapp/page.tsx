import Link from 'next/link';
import { requireRole } from '@/lib/supabase/require-role';
import { createSupabaseServiceClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function WhatsAppDeliveries({ searchParams }: { searchParams: Promise<{ pedido?: string }> }) {
  await requireRole(['admin', 'soporte', 'bodega']);
  const { pedido } = await searchParams;
  const db = createSupabaseServiceClient();
  let query = db.from('delivery_proofs').select('pedido_id,requested_order,courier_name,object_path,sent_at,outcome,reason')
    .order('sent_at', { ascending: false }).limit(100);
  if (pedido && /^[1-9]\d{0,8}$/.test(pedido)) query = query.eq('requested_order', Number(pedido));
  const { data, error } = await query;
  if (error) throw new Error('No se pudieron consultar las entregas.');
  const rows = await Promise.all((data || []).map(async row => {
    const { data: signed } = await db.storage.from('delivery-proofs').createSignedUrl(row.object_path, 300);
    return { ...row, url: signed?.signedUrl || null };
  }));
  return <section className="space-y-4 text-white">
    <Link href="/admin/pedidos" className="text-emerald-300">← Pedidos</Link>
    <h1 className="text-2xl font-bold">Respaldos de entrega por WhatsApp</h1>
    <p className="text-sm text-gray-300">{pedido ? `Pedido #${pedido}` : 'Últimas 100 confirmaciones y registros para revisar.'}</p>
    {!rows.length && <p>No hay respaldos registrados.</p>}
    {rows.map((row, index) => <article key={`${row.sent_at}-${index}`} className="rounded-xl border border-white/15 p-4 space-y-2">
      <p className="font-semibold">{row.requested_order ? <Link href={`/admin/pedidos/${row.requested_order}`}>Pedido #{row.requested_order}</Link> : 'Pedido sin identificar'} · {row.outcome === 'delivered' ? 'Entregado' : row.outcome === 'already_delivered' ? 'Ya entregado' : 'Revisar'}</p>
      <p className="text-sm text-gray-300">{row.courier_name} · {new Date(row.sent_at).toLocaleString('es-CL', { timeZone: 'America/Santiago' })}</p>
      {row.reason && <p className="text-amber-300 text-sm">{row.reason}</p>}
      {row.url ? <a href={row.url} target="_blank" rel="noreferrer" className="text-emerald-300 underline">Abrir foto de respaldo</a> : <p>Foto temporalmente no disponible.</p>}
    </article>)}
  </section>;
}
