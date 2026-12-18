import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/supabase/require-role';
import { PageHeader } from '../_ui/AdminUI';

export const dynamic = 'force-dynamic';

type CartRow = {
  id: string;
  order_id: number | null;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  subtotal: number | null;
  contactado: boolean | null;
  recuperado: boolean | null;
  last_activity_at: string | null;
  contacted_at?: string | null;
  recovered_at?: string | null;
  recovery_attempts?: number | null;
};

function money(value: unknown) {
  return `$${Number(value || 0).toLocaleString('es-CL')}`;
}

function date(value: unknown) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('es-CL', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Santiago' }).format(new Date(String(value)));
}

export default async function RecuperacionPage() {
  await requireRole(['admin', 'soporte']);
  const db = createSupabaseServiceClient();
  const since = new Date(Date.now() - 30 * 86400000).toISOString();

  const [cartFull, ordersResult, conversionResult, stagesResult] = await Promise.all([
    db.from('carritos_abandonados')
      .select('id,order_id,nombre,email,telefono,subtotal,contactado,recuperado,last_activity_at,contacted_at,recovered_at,recovery_attempts')
      .gte('last_activity_at', since)
      .order('last_activity_at', { ascending: false })
      .limit(200),
    db.from('pedidos')
      .select('id,total,estado,payment_status,source_channel,created_at,updated_at,nombre_cliente,customer_email')
      .eq('source_channel', 'web')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(500),
    db.from('conversion_events')
      .select('event_name,status,order_id,created_at,value')
      .in('event_name', ['InitiateCheckout', 'Purchase'])
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(500),
    db.from('checkout_stage_events')
      .select('event_id,stage,outcome,order_id,session_id,metadata,created_at')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(300),
  ]);

  let carts = (cartFull.data || []) as CartRow[];
  if (cartFull.error) {
    // The page remains readable while a preview is waiting for the additive
    // recovery migration. Existing production columns are enough for the core
    // dashboard counts.
    const fallback = await db.from('carritos_abandonados')
      .select('id,order_id,nombre,email,telefono,subtotal,contactado,recuperado,last_activity_at')
      .gte('last_activity_at', since)
      .order('last_activity_at', { ascending: false })
      .limit(200);
    carts = (fallback.data || []) as CartRow[];
  }

  const orders = ordersResult.data || [];
  const conversions = conversionResult.data || [];
  const stages = stagesResult.error ? [] : stagesResult.data || [];
  const paid = orders.filter((order: any) => order.payment_status === 'paid' || order.estado === 'Pagado');
  const pending = orders.filter((order: any) => ['pending', 'Pendiente'].includes(String(order.payment_status || order.estado)));
  const rejected = orders.filter((order: any) => ['failed', 'rejected', 'cancelled', 'Cancelado'].includes(String(order.payment_status || order.estado)));
  const initiated = conversions.filter((event: any) => event.event_name === 'InitiateCheckout').length;
  const purchases = conversions.filter((event: any) => event.event_name === 'Purchase' && event.status === 'sent').length;
  const abandoned = carts.filter((cart) => !cart.recuperado && !cart.order_id);
  const recovered = carts.filter((cart) => Boolean(cart.recuperado));

  const cards = [
    ['Carritos activos', abandoned.length, 'text-amber-300'],
    ['Carritos recuperados', recovered.length, 'text-neon'],
    ['Checkouts iniciados', initiated, 'text-violet-300'],
    ['Pagos pendientes', pending.length, 'text-yellow-300'],
    ['Pagos rechazados/cancelados', rejected.length, 'text-red-300'],
    ['Compras confirmadas', purchases || paid.length, 'text-neon'],
  ];

  return (
    <div className="max-w-[1100px] space-y-6 text-crema">
      <PageHeader eyebrow="✦ Conversión" title="Recuperación y estado del checkout" />
      <p className="max-w-3xl text-sm text-white/60">Vista de 30 días para distinguir carritos abandonados, pedidos pendientes, pagos rechazados y compras confirmadas. Este panel es solo de consulta.</p>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {cards.map(([label, value, color]) => <div key={String(label)} className="rounded-2xl border border-white/10 bg-[#050e0a] p-4"><div className="text-[10px] uppercase tracking-wider text-white/45">{label}</div><div className={`mt-2 text-2xl font-black ${color}`}>{value}</div></div>)}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border border-white/10 bg-[#050e0a] p-5">
          <h2 className="mb-4 text-base font-bold text-white">Carritos recientes</h2>
          <div className="space-y-3">
            {carts.slice(0, 12).map((cart) => {
              const state = cart.recuperado ? 'Recuperado' : cart.order_id ? 'Asociado a pedido' : cart.contactado ? 'Contactado' : 'Pendiente';
              return <div key={cart.id} className="rounded-xl border border-white/8 bg-white/[0.025] p-3 text-xs">
                <div className="flex items-center justify-between gap-3"><strong className="text-white">{cart.nombre || cart.email || cart.telefono || 'Cliente sin datos'}</strong><span className="text-neon">{state}</span></div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-white/50"><span>{money(cart.subtotal)}</span><span>{cart.order_id ? `Pedido #${cart.order_id}` : 'Sin pedido'}</span><span>{date(cart.last_activity_at)}</span></div>
              </div>;
            })}
            {carts.length === 0 && <p className="text-sm text-white/45">No hay carritos en los últimos 30 días.</p>}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#050e0a] p-5">
          <h2 className="mb-4 text-base font-bold text-white">Pedidos y pagos recientes</h2>
          <div className="space-y-3">
            {orders.slice(0, 12).map((order: any) => <div key={order.id} className="rounded-xl border border-white/8 bg-white/[0.025] p-3 text-xs">
              <div className="flex items-center justify-between gap-3"><strong className="text-white">Pedido #{order.id}</strong><span className={order.payment_status === 'paid' ? 'text-neon' : 'text-yellow-300'}>{order.payment_status || order.estado || '—'}</span></div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-white/50"><span>{money(order.total)}</span><span>{order.customer_email || order.nombre_cliente || 'Sin contacto'}</span><span>{date(order.created_at)}</span></div>
            </div>)}
            {orders.length === 0 && <p className="text-sm text-white/45">No hay pedidos web en los últimos 30 días.</p>}
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-white/10 bg-[#050e0a] p-5">
        <h2 className="mb-3 text-base font-bold text-white">Trazabilidad técnica</h2>
        <p className="text-xs text-white/50">{stages.length} etapas registradas. Las nuevas etapas se deduplican por sesión, pedido y evento.</p>
        <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          {Array.from(new Set(stages.map((stage: any) => String(stage.stage)))).slice(0, 12).map((stage) => <div key={stage} className="rounded-lg border border-neon/15 bg-neon/[0.04] px-3 py-2 text-xs text-neon">{stage}</div>)}
        </div>
      </section>
    </div>
  );
}
