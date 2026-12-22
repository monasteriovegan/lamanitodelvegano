import { paymentChannelLabel } from '@/lib/orders/payment-channel';
import Link from 'next/link';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/supabase/require-role';
import type { OperationalStatus } from '@/types/domain';
import { OrderRepository } from '@/lib/repositories/orders-repository';
import { toPrintOrder } from '@/lib/orders/order-print';
import OrderPrintActions from './OrderPrintActions';
import {
  chileTodayYmd,
  compareDeliveryDates,
  formatDeliveryDateChip,
  formatDeliveryDateLong,
  isDeliveryDateBefore,
  normalizeDeliveryDate,
  summarizeDeliveryDates,
} from '@/lib/orders/delivery-date';

export const dynamic = 'force-dynamic';

const STATUS_LABELS: Record<OperationalStatus, string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  processing: 'Procesando',
  shipped: 'Enviado',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

const CHANNEL_LABELS: Record<string, { label: string; icon: string; className: string }> = {
  instagram: { label: 'Instagram', icon: '◎', className: 'bg-fuchsia-500/10 text-fuchsia-200 border-fuchsia-500/30' },
  whatsapp: { label: 'WhatsApp', icon: '💬', className: 'bg-emerald-500/10 text-emerald-200 border-emerald-500/30' },
  web: { label: 'Web', icon: '🌐', className: 'bg-sky-500/10 text-sky-200 border-sky-500/30' },
  manual: { label: 'Manual', icon: '✎', className: 'bg-white/5 text-white/80 border-white/15' },
  conversation: { label: 'Conversación', icon: '💬', className: 'bg-white/5 text-white/80 border-white/15' },
};

function channelInfo(source: unknown) {
  const key = String(source || 'web').toLowerCase();
  return CHANNEL_LABELS[key] || { label: key || 'Web', icon: '•', className: 'bg-white/5 text-white/80 border-white/15' };
}

function paymentMethodLabel(method: unknown) {
  const key = String(method || '').trim().toLowerCase();
  const labels: Record<string, string> = {
    transfer: 'Transferencia',
    mercadopago: 'Mercado Pago',
    flow: 'Flow',
    cash: 'Efectivo',
    card: 'Tarjeta',
    other: 'Otro',
    whatsapp: 'Por definir (WhatsApp)',
  };
  return labels[key] || (key ? key : 'Sin registrar');
}

const STATUS_COLORS: Record<OperationalStatus, { bg: string; text: string; border: string }> = {
  pending: { bg: 'rgba(245,158,11,0.15)', text: '#f59e0b', border: 'rgba(245,158,11,0.3)' },
  confirmed: { bg: 'rgba(52,211,153,0.15)', text: '#34d399', border: 'rgba(52,211,153,0.3)' },
  processing: { bg: 'rgba(139,92,246,0.15)', text: '#a78bfa', border: 'rgba(139,92,246,0.3)' },
  shipped: { bg: 'rgba(56,189,248,0.15)', text: '#38bdf8', border: 'rgba(56,189,248,0.3)' },
  delivered: { bg: 'rgba(0,255,179,0.15)', text: '#00ffb3', border: 'rgba(0,255,179,0.3)' },
  cancelled: { bg: 'rgba(239,68,68,0.15)', text: '#ef4444', border: 'rgba(239,68,68,0.3)' },
};

type OrderQuery = {
  buscar?: string;
  status?: string;
  entrega?: string;
  ordenar?: string;
  vista?: string;
  periodo?: string;
};

interface PageProps {
  searchParams: Promise<OrderQuery>;
}

function ordersHref(query: OrderQuery) {
  const params = new URLSearchParams();
  if (query.buscar) params.set('buscar', query.buscar);
  if (query.status && query.status !== 'todos') params.set('status', query.status);
  if (query.entrega) params.set('entrega', query.entrega);
  if (query.ordenar) params.set('ordenar', query.ordenar);
  if (query.vista === 'historial') params.set('vista', query.vista);
  if (query.periodo) params.set('periodo', query.periodo);
  const serialized = params.toString();
  return serialized ? `/admin/pedidos?${serialized}` : '/admin/pedidos';
}

function paymentBadge(status: unknown) {
  const value = String(status || 'pending').toLowerCase();
  const paid = value === 'paid';
  const labels: Record<string, string> = {
    paid: 'Pagado',
    pending: 'Pendiente',
    partial: 'Parcial',
    refunded: 'Reembolsado',
    failed: 'Fallido',
  };
  return {
    label: labels[value] || value,
    className: paid
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : 'bg-amber-500/15 text-amber-200 border-amber-500/30',
  };
}

export default async function AdminPedidosPage({ searchParams }: PageProps) {
  const admin = await requireRole(['admin', 'soporte', 'bodega']);
  const { buscar = '', status, entrega = '', ordenar = '', vista, periodo = '' } = await searchParams;
  const showingHistory = vista === 'historial';
  const today = chileTodayYmd();

  const supabase = createSupabaseServiceClient();
  const reconciliation = admin.rol === 'admin' || admin.rol === 'soporte'
    ? await supabase.from('payment_reconciliation_queue')
      .select('id,amount,payer_name,notes,linked_conversation_id,observed_at')
      .eq('business_unit_id', 'f3b57ce7-0796-40e5-94f1-07cb2b48ba85')
      .eq('status', 'unmatched').order('observed_at', { ascending: false }).limit(100)
    : { data: [], error: null };
  if (reconciliation.error) console.error('payment_reconciliation_list_failed', reconciliation.error.message);
  const orderRepository = new OrderRepository(supabase);
  const allOrders = await orderRepository.list();
  const isClosed = (order: any) => ['cancelled', 'delivered'].includes(String(order.status || '').toLowerCase());
  const isPickup = (order: any) => String(order.shipping_zone_name || '').toLowerCase() === 'retiro en punto acordado';
  const historicalOrders = allOrders.filter((order: any) => isClosed(order)
    || isDeliveryDateBefore(order.delivery_date, today));
  const historyPeriods = Array.from(new Set(historicalOrders
    .filter((order: any) => order.delivery_date)
    .map((order: any) => String(order.delivery_date).slice(0, 7)))).sort().reverse();
  const periodOptions = [...historyPeriods, ...(historicalOrders.some((order: any) => !order.delivery_date) ? ['sin-fecha'] : [])];
  const activePeriod = periodo === 'todos' || periodOptions.includes(periodo) ? periodo : 'todos';
  const periodHistoryOrders = historicalOrders.filter((order: any) => activePeriod === 'todos'
    || (activePeriod === 'sin-fecha' ? !order.delivery_date : String(order.delivery_date || '').startsWith(`${activePeriod}-`)));
  const upcomingOrders = allOrders.filter((order: any) => !isClosed(order)
    && (!order.delivery_date || !isDeliveryDateBefore(order.delivery_date, today)));
  const overdueOrders = allOrders.filter((order: any) => !isClosed(order)
    && isDeliveryDateBefore(order.delivery_date, today));
  const viewOrders = showingHistory ? periodHistoryOrders : upcomingOrders;
  const counts: Record<string, number> = {};
  viewOrders.forEach((row: { status: string }) => {
    if (row.status) counts[row.status] = (counts[row.status] || 0) + 1;
  });
  const totalCount = viewOrders.length;
  const deliverySummary = summarizeDeliveryDates((showingHistory ? periodHistoryOrders : upcomingOrders).filter((order: any) => !isPickup(order)));
  const searchOrders = status && status !== 'todos'
    ? viewOrders.filter((order: any) => order.status === status)
    : viewOrders;
  const buscarLower = buscar.toLowerCase().trim();
  const filteredOrders = searchOrders.filter((o: any) => {
    const dateMatches = !entrega
      || (entrega === 'sin-fecha' ? !normalizeDeliveryDate(o.delivery_date) : normalizeDeliveryDate(o.delivery_date) === entrega);
    if (!dateMatches) return false;
    if (!buscarLower) return true;
    const numMatch = (o.order_number || o.id || '').toLowerCase().includes(buscarLower);
    const nameMatch = (o.customer_name || '').toLowerCase().includes(buscarLower);
    const instagramMatch = Boolean(o.instagram_username && String(o.instagram_username).toLowerCase().replace(/^@/, '').includes(buscarLower.replace(/^@/, '')));
    const emailMatch = (o.customer_email || '').toLowerCase().includes(buscarLower);
    const phoneMatch = (o.customer_phone || '').toLowerCase().includes(buscarLower);
    const zoneMatch = (o.shipping_zone_name || '').toLowerCase().includes(buscarLower);
    const channelMatch = String(o.source || '').toLowerCase().includes(buscarLower)
      || channelInfo(o.source).label.toLowerCase().includes(buscarLower);
    const paymentMatch = String(o.payment_method || '').toLowerCase().includes(buscarLower)
      || paymentMethodLabel(o.payment_method).toLowerCase().includes(buscarLower)
      || paymentChannelLabel(o.payment_channel).toLowerCase().includes(buscarLower);
    return numMatch || nameMatch || instagramMatch || emailMatch || phoneMatch || zoneMatch || channelMatch || paymentMatch;
  });
  const orders = ordenar === 'entrega-asc'
    ? [...filteredOrders].sort(compareDeliveryDates)
    : filteredOrders;
  const dayOrders = entrega && entrega !== 'sin-fecha'
    ? allOrders.filter((order) => normalizeDeliveryDate(order.delivery_date) === entrega && ['pending', 'confirmed', 'processing'].includes(order.status)).map(toPrintOrder)
    : [];

  const fmtCLP = (val: number) => `$${val.toLocaleString('es-CL')}`;
  const hasFilters = Boolean(buscar || (status && status !== 'todos') || entrega || ordenar);

  return (
    <div className="max-w-[1200px] w-full">
      {!!reconciliation.data?.length && <section className="mb-6 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4">
        <h2 className="text-lg font-bold text-amber-200">Pagos por conciliar ({reconciliation.data.length})</h2>
        <p className="text-xs text-white/65 mt-1">Comprobantes sin pedido vinculado. Verificar el abono y los detalles antes de registrar la venta.</p>
        <div className="mt-3 space-y-2">{reconciliation.data.map(row => <div key={row.id} className="rounded-lg border border-white/10 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-white">{row.payer_name || 'Sin nombre'} · ${Number(row.amount).toLocaleString('es-CL')}</strong>
          {row.linked_conversation_id && <Link className="text-neon underline" href={`/admin/conversaciones?conversationId=${encodeURIComponent(row.linked_conversation_id)}`}>Abrir conversación</Link>}</div>
          <p className="text-white/70 mt-1">{row.notes}</p>
        </div>)}</div>
      </section>}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="text-[11px] tracking-[4px] text-neon uppercase font-display mb-1">✦ Gestión Comercial & Logística</p>
          <h1 className="font-display font-bold text-3xl text-white">Pedidos</h1>
          <Link href="/admin/entregas-whatsapp" className="text-sm text-neon underline">Respaldos de entrega WhatsApp</Link>
        </div>
        {(admin.rol === 'admin' || admin.rol === 'soporte') && (
          <Link href="/admin/pedidos/nuevo" className="bg-neon hover:bg-white text-[#020705] px-5 py-2.5 rounded-lg text-sm font-bold transition-all shadow-[0_0_12px_rgba(0,255,179,0.25)]">
            + Nuevo pedido
          </Link>
        )}
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Link href={ordersHref({ buscar, status, ordenar })} className={`rounded-lg border px-4 py-2 text-xs font-bold ${!showingHistory ? 'border-neon bg-neon/15 text-neon' : 'border-white/10 bg-white/5 text-white/65 hover:text-white'}`}>
          Próximas jornadas ({upcomingOrders.length})
        </Link>
          <Link href={ordersHref({ vista: 'historial', periodo: 'todos' })} className={`rounded-lg border px-4 py-2 text-xs font-bold ${showingHistory ? 'border-neon bg-neon/15 text-neon' : 'border-white/10 bg-white/5 text-white/65 hover:text-white'}`}>
          Historial ({historicalOrders.length})
        </Link>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-4">
        <Link href={ordersHref({ buscar, entrega, ordenar, vista, periodo: activePeriod })} className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap border transition-all ${!status || status === 'todos' ? 'bg-[rgba(0,255,179,0.15)] border-neon text-neon' : 'bg-white/5 border-white/10 text-muted hover:text-white'}`}>Todos ({totalCount})</Link>
        {(Object.keys(STATUS_LABELS) as OperationalStatus[]).map((key) => {
          const count = counts[key] || 0;
          const isActive = status === key;
          const style = STATUS_COLORS[key];
          return (
            <Link key={key} href={ordersHref({ buscar, status: key, entrega, ordenar, vista, periodo: activePeriod })} className="px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap border transition-all" style={{ backgroundColor: isActive ? style.bg : 'rgba(255,255,255,0.03)', borderColor: isActive ? style.border : 'rgba(255,255,255,0.08)', color: isActive ? style.text : '#888888' }}>
              {STATUS_LABELS[key]} ({count})
            </Link>
          );
        })}
      </div>

      {!showingHistory && overdueOrders.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] p-3">
          <div>
            <p className="text-xs font-bold text-amber-200">⚠️ {overdueOrders.length} pedidos con entrega vencida por cerrar</p>
            <p className="mt-1 text-[11px] text-white/55">Siguen pendientes de atención y también están disponibles en el historial.</p>
          </div>
          <Link href={ordersHref({ vista: 'historial', periodo: 'todos' })} className="rounded-lg border border-amber-300/25 px-3 py-1.5 text-xs font-bold text-amber-100 hover:bg-amber-300/10">Revisar atrasados →</Link>
        </div>
      )}

      <div className="mb-6 rounded-xl border border-white/10 bg-white/[0.02] p-3">
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-[10px] font-display font-bold uppercase tracking-[2px] text-white/50">{showingHistory ? 'Jornadas del período' : 'Próximas jornadas de entrega'}</p>
          <Link href={ordersHref({ buscar, status, ordenar, vista })} className={`text-[10px] font-bold ${!entrega ? 'text-neon' : 'text-white/45 hover:text-white'}`}>Todas</Link>
        </div>
        {showingHistory && (
          <form method="GET" action="/admin/pedidos" className="mb-3 flex items-center gap-2">
            <input type="hidden" name="vista" value="historial" />
            <label htmlFor="periodo-entregas" className="text-[11px] text-white/55">Período</label>
            <select id="periodo-entregas" name="periodo" defaultValue={activePeriod} className="rounded-lg border border-white/10 bg-[#07100d] px-3 py-1.5 text-xs text-white" disabled={!periodOptions.length}>
              <option value="todos">Todos los períodos</option>
              {periodOptions.map((key) => <option key={key} value={key}>{key === 'sin-fecha' ? 'Sin fecha' : new Date(`${key}-01T12:00:00`).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' })}</option>)}
            </select>
            <button className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/75 hover:bg-white/5">Ver</button>
          </form>
        )}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {deliverySummary.map(({ date, count, total, unpaidCount }) => {
            const key = date || 'sin-fecha';
            const isActive = entrega === key;
            return (
              <Link
                key={key}
                href={ordersHref({ buscar, status, entrega: key, ordenar, vista, periodo: activePeriod })}
                className={`whitespace-nowrap rounded-lg border px-3 py-2 text-left transition-colors ${isActive ? 'border-neon bg-neon/15 text-neon' : date ? 'border-white/10 bg-white/5 text-white/75 hover:border-white/25' : 'border-amber-400/25 bg-amber-400/10 text-amber-200 hover:border-amber-400/45'}`}
              >
                <span className="block text-xs font-bold">{date ? `📅 ${formatDeliveryDateChip(date)} · ${count}` : `⚠️ Sin fecha · ${count}`}</span>
                {date && <span className="mt-1 block text-[10px] font-medium opacity-70">${total.toLocaleString('es-CL')} · {unpaidCount} pagos por revisar</span>}
              </Link>
            );
          })}
          {deliverySummary.length === 0 && <span className="px-2 py-2 text-xs text-white/45">{showingHistory ? 'No hay jornadas en este período.' : 'Todavía no hay jornadas futuras con pedidos activos.'}</span>}
        </div>
      </div>

      <form method="GET" action="/admin/pedidos" className="flex flex-wrap gap-2.5 mb-6">
        <input name="buscar" defaultValue={buscar} placeholder="Buscar por cliente, @Instagram, N° pedido, teléfono o canal..." className="flex-1 min-w-[260px] bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-4 py-2 text-sm text-white focus:outline-none focus:border-neon" />
        <select name="ordenar" defaultValue={ordenar} className="bg-[#07100d] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-neon">
          <option value="">Más recientes</option>
          <option value="entrega-asc">Entrega más próxima</option>
        </select>
        {status && <input type="hidden" name="status" value={status} />}
        {entrega && <input type="hidden" name="entrega" value={entrega} />}
        {showingHistory && <input type="hidden" name="vista" value="historial" />}
        {showingHistory && <input type="hidden" name="periodo" value={activePeriod} />}
        <button type="submit" className="bg-neon hover:bg-white text-[#020705] px-6 py-2 rounded-lg text-sm font-bold transition-all shadow-[0_0_10px_rgba(0,255,179,0.2)]">Aplicar</button>
        {hasFilters && <Link href="/admin/pedidos" className="border border-white/10 hover:border-white/20 text-muted px-4 py-2 rounded-lg text-sm flex items-center hover:text-white transition-colors">Limpiar filtros</Link>}
      </form>

      <div className="mb-6">
        {entrega && entrega !== 'sin-fecha' ? <>
          <OrderPrintActions orders={dayOrders} batch />
          <p className="mt-2 text-xs text-white/55">Se incluyen los {dayOrders.length} pedidos activos de la jornada seleccionada, sin importar los filtros de búsqueda o estado.</p>
        </> : <p className="rounded-xl border border-white/10 p-3 text-sm text-white/60">Selecciona una jornada de entrega para imprimir producción y despacho en conjunto.</p>}
      </div>
      <div className="hidden md:block bg-white/[0.02] border border-[rgba(0,255,179,0.12)] rounded-xl overflow-x-auto mb-6">
        <table className="w-full min-w-[1100px] text-left border-collapse">
          <thead>
            <tr className="border-b border-[rgba(0,255,179,0.12)] bg-white/[0.02]">
              <th className="px-3 py-3 text-[10px] tracking-wider text-neon uppercase font-display">Número</th>
              <th className="px-3 py-3 text-[10px] tracking-wider text-neon uppercase font-display">Cliente</th>
              <th className="px-3 py-3 text-[10px] tracking-wider text-neon uppercase font-display">Pago / medio</th>
              <th className="px-3 py-3 text-[10px] tracking-wider text-neon uppercase font-display">Canal</th>
              <th className="px-3 py-3 text-[10px] tracking-wider text-neon uppercase font-display">Entrega</th>
              <th className="px-3 py-3 text-[10px] tracking-wider text-neon uppercase font-display">Total</th>
              <th className="px-3 py-3 text-[10px] tracking-wider text-neon uppercase font-display">Estado</th>
              <th className="px-3 py-3 text-[10px] tracking-wider text-neon uppercase font-display">Creado</th>
              <th className="sticky right-0 z-20 bg-[#07100d] px-3 py-3 text-[10px] tracking-wider text-neon uppercase font-display text-right">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {orders.map((o: any) => {
              const opStatus = (o.status || 'pending') as OperationalStatus;
              const colorStyle = STATUS_COLORS[opStatus] || STATUS_COLORS.pending;
              const isTransferPending = o.payment_method === 'transfer' && o.payment_status !== 'paid';
              const channel = channelInfo(o.source);
              const payment = paymentBadge(o.payment_status);
              return (
                <tr key={o.id} className="group hover:bg-white/[0.03] transition-colors">
                  <td className="px-3 py-3"><Link href={`/admin/pedidos/${o.id}`} className="font-mono text-xs text-neon font-semibold hover:text-white transition-colors">{o.order_number || `MAN-${o.id.substring(0, 8)}`}</Link></td>
                  <td className="px-3 py-3"><div className="font-semibold text-white text-sm">{o.customer_name || 'Sin nombre'}</div>{o.instagram_username && <div className="text-xs text-fuchsia-300">{o.instagram_username}</div>}<div className="text-xs text-muted">{o.customer_email || o.customer_phone || ''}</div></td>
                  <td className="px-3 py-3"><div className="flex flex-col items-start gap-1"><span className={`inline-flex text-[10px] font-mono font-bold px-2.5 py-1 rounded-full border ${payment.className}`}>Pago: {payment.label}</span><span className="text-[10px] font-semibold text-white/70">Medio: {paymentMethodLabel(o.payment_method)}</span><span className="text-[10px] text-sky-300">{paymentChannelLabel(o.payment_channel)}</span></div></td>
                  <td className="px-3 py-3"><span className={`inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full border ${channel.className}`}><span aria-hidden="true">{channel.icon}</span>{channel.label}</span></td>
                  <td className="px-3 py-3 text-xs">
                    {isPickup(o)
                      ? <span className="font-semibold text-neon">🌱 Retiro por coordinar</span>
                      : o.delivery_date
                      ? <span className="font-semibold text-white">📅 {formatDeliveryDateLong(o.delivery_date)}</span>
                      : <span className="font-semibold text-amber-300">⚠️ Fecha pendiente</span>}
                  </td>
                  <td className="px-3 py-3 font-bold text-white text-sm font-display">{fmtCLP(o.total || 0)}</td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full font-semibold border" style={{ backgroundColor: colorStyle.bg, color: colorStyle.text, borderColor: colorStyle.border }}>{STATUS_LABELS[opStatus] || opStatus}</span>
                      {isTransferPending && <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">🏦 Confirmar pago</span>}
                      {o.print_count > 0 && <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold" title={o.last_printed_at ? `Última impresión: ${new Date(o.last_printed_at).toLocaleString('es-CL')}` : 'Impreso'}>✓ {o.print_count > 1 ? `Reimpreso (${o.print_count})` : 'Impreso'}</span>}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-xs text-muted font-mono">{new Date(o.created_at).toLocaleDateString('es-CL')}</td>
                  <td className="sticky right-0 z-10 bg-[#07100d] px-3 py-3 text-right transition-colors group-hover:bg-[#0b1712]"><Link href={`/admin/pedidos/${o.id}`} className="inline-flex items-center gap-1 rounded-lg border border-neon/20 bg-neon/10 px-3 py-1.5 text-xs font-semibold text-neon transition-colors hover:bg-neon hover:text-[#020705]">Gestionar →</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {orders.length === 0 && <div className="py-16 text-center text-muted text-sm"><span className="text-3xl block mb-2">📦</span>No hay pedidos que coincidan con la búsqueda o filtro seleccionado.</div>}
      </div>

      <div className="block md:hidden flex flex-col gap-3">
        {orders.map((o: any) => {
          const opStatus = (o.status || 'pending') as OperationalStatus;
          const colorStyle = STATUS_COLORS[opStatus] || STATUS_COLORS.pending;
          const isTransferPending = o.payment_method === 'transfer' && o.payment_status !== 'paid';
          const channel = channelInfo(o.source);
          const payment = paymentBadge(o.payment_status);
          return (
            <div key={o.id} className="bg-white/[0.02] border border-[rgba(0,255,179,0.1)] rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap"><span className="font-mono font-bold text-neon text-sm">{o.order_number || `MAN-${o.id.substring(0, 8)}`}</span><span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${channel.className}`}><span aria-hidden="true">{channel.icon}</span>{channel.label}</span></div>
                <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full font-semibold border" style={{ backgroundColor: colorStyle.bg, color: colorStyle.text, borderColor: colorStyle.border }}>{STATUS_LABELS[opStatus] || opStatus}</span>
              </div>
              <div><div className="font-semibold text-white text-sm">{o.customer_name || 'Sin nombre'}</div>{o.instagram_username && <div className="text-xs text-fuchsia-300">{o.instagram_username}</div>}<div className="text-xs text-muted">{[o.customer_email, o.customer_phone].filter(Boolean).join(' · ')}</div></div>
              <div className={`rounded-lg border px-3 py-2 text-xs font-bold ${o.delivery_date || isPickup(o) ? 'border-neon/20 bg-neon/[0.06] text-white' : 'border-amber-400/25 bg-amber-400/10 text-amber-200'}`}>
                {isPickup(o) ? '🌱 Retiro: lugar y horario por coordinar' : o.delivery_date ? `📅 Entrega: ${formatDeliveryDateLong(o.delivery_date)}` : '⚠️ Fecha de entrega pendiente'}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-col items-start gap-1"><span className={`inline-flex text-[10px] font-mono font-bold px-2.5 py-1 rounded-full border ${payment.className}`}>Pago: {payment.label}</span><span className="text-[10px] font-semibold text-white/70">Medio: {paymentMethodLabel(o.payment_method)}</span><span className="text-[10px] text-sky-300">{paymentChannelLabel(o.payment_channel)}</span></div>{o.print_count > 0 && <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">✓ {o.print_count > 1 ? `Reimpreso (${o.print_count})` : 'Impreso'}</span>}</div>
              <div className="flex items-center justify-between pt-2 border-t border-white/5"><span className="font-bold text-white text-base font-display">{fmtCLP(o.total || 0)}</span><Link href={`/admin/pedidos/${o.id}`} className="bg-white/5 hover:bg-neon hover:text-[#020705] border border-white/10 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white transition-all">Gestionar →</Link></div>
              {isTransferPending && <div className="text-[11px] bg-purple-500/10 text-purple-300 border border-purple-500/20 px-3 py-1.5 rounded-lg">🏦 Pago por transferencia pendiente de verificación</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
