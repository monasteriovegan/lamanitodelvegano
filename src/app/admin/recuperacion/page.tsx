import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/supabase/require-role';
import { Badge, EmptyState, PageHeader, SectionCard, StatCard } from '../_ui/AdminUI';

export const dynamic = 'force-dynamic';
const money = (value: number) => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(value);

export default async function CartRecoveryPage() {
  await requireRole(['admin']);
  const db = createSupabaseServiceClient();
  const { data, error } = await db.from('carritos_abandonados')
    .select('id,nombre,email,telefono,items,subtotal,source_channel,metadata,created_at,last_activity_at,contactado,recuperado,recovery_attempts,recovery_delivery_status,recovery_delivery_message_id,last_contact_error')
    .order('last_activity_at', { ascending: false })
    .limit(200);
  const carts = data || [];
  const waiting = carts.filter((cart) => !cart.recuperado && Number(cart.recovery_attempts || 0) < 2);
  const sent = carts.filter((cart) => Number(cart.recovery_attempts || 0) > 0);
  const recovered = carts.filter((cart) => cart.recuperado);
  return <>
    <PageHeader eyebrow="VENTAS · SEGUIMIENTO" title="Recuperación de carritos" />
    {error && <SectionCard><p className="text-rojo text-sm">No se pudo leer el registro de recuperación.</p></SectionCard>}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 mb-5">
      <StatCard label="Pendientes de seguimiento" value={String(waiting.length)} />
      <StatCard label="Mensajes registrados" value={String(sent.reduce((sum, c) => sum + Number(c.recovery_attempts || 0), 0))} accento="gold" />
      <StatCard label="Marcados como recuperados" value={String(recovered.length)} accento="neon" hint="El pago confirmado vincula carrito y pedido" />
    </div>
    <SectionCard title="Actividad reciente">
      {carts.length === 0 ? <EmptyState emoji="🛒" texto="Todavía no hay carritos guardados." /> : <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead className="text-muted"><tr><th className="p-2">Cliente</th><th className="p-2">Carrito</th><th className="p-2">Última actividad</th><th className="p-2">Seguimiento</th><th className="p-2">Entrega</th></tr></thead>
          <tbody>{carts.map((cart) => <tr key={cart.id} className="border-t border-white/10 align-top">
            <td className="p-2"><div className="font-semibold text-white">{cart.nombre || 'Sin nombre'}</div><div className="text-muted">{cart.email || cart.telefono || 'Sin contacto'}</div></td>
            <td className="p-2"><div>{money(Number(cart.subtotal || 0))}</div><div className="text-muted">{Array.isArray(cart.items) ? cart.items.length : 0} productos</div></td>
            <td className="p-2">{cart.last_activity_at ? new Date(cart.last_activity_at).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : '—'}<div className="text-muted">{cart.source_channel || 'Web'}</div><div className="text-muted">{cart.metadata?.storefront_attribution?.utm_campaign || cart.metadata?.storefront_attribution?.utm_source || cart.metadata?.storefront_attribution?.fbclid ? `Atribución capturada: ${cart.metadata?.storefront_attribution?.utm_campaign || cart.metadata?.storefront_attribution?.utm_source || 'Meta click'}` : 'Sin datos de campaña'}</div></td>
            <td className="p-2"><Badge tono={cart.recuperado ? 'neon' : Number(cart.recovery_attempts || 0) >= 2 ? 'neutro' : 'am'}>{cart.recuperado ? 'Pedido completado' : `${Number(cart.recovery_attempts || 0)}/2 mensajes`}</Badge></td>
            <td className="p-2"><div>{cart.recovery_delivery_status || 'Sin envío'}</div><div className="text-muted break-all">{cart.recovery_delivery_message_id || cart.last_contact_error || '—'}</div></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </SectionCard>
  </>;
}
