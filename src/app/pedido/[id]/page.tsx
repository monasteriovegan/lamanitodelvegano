import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/components/layout/SiteShell';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { PurchaseTracking } from './PurchaseTracking';
import { PaymentReturnRefresh } from './PaymentReturnRefresh';
import { ClearCartOnPaid, PaymentReturnStage } from './OrderPaymentState';

export default async function PedidoConfirmacionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) notFound();

  const supabase = createSupabaseServiceClient();
  const { data: pedido, error } = await supabase
    .from('pedidos')
    .select('id,total,estado,payment_status,nombre_cliente,items,tracking_number,source_channel,metodopago')
    .eq('id', numericId)
    .maybeSingle();

  if (error || !pedido) notFound();

  const esExito = pedido.estado === 'Pagado' && pedido.payment_status === 'paid';
  const esPedidoWeb = String(pedido.source_channel || '').trim().toLowerCase() === 'web';
  const debeMedirCompra = esExito && esPedidoWeb;
  const orderId = String(pedido.id);
  const trackingId = String(pedido.tracking_number || '').trim();

  let trackingItems = (pedido.items || []) as Array<{
    sku?: string;
    variantSku?: string;
    variant_sku?: string;
    variantId?: string;
    variant_id?: string;
    productoId?: string;
    producto_id?: string;
    nombre?: string;
    name?: string;
    precio?: number;
    qty?: number;
  }>;

  if (esExito && trackingItems.length > 0) {
    const missingSku = trackingItems.some((i) => !i.sku && !i.variantSku && !i.variant_sku);
    if (missingSku) {
      const productIds = trackingItems.map((i) => i.productoId || i.producto_id).filter(Boolean) as string[];
      const variantIds = trackingItems.map((i) => i.variantId || i.variant_id).filter(Boolean) as string[];
      const [prodsRes, varsRes] = await Promise.all([
        productIds.length > 0 ? supabase.from('productos').select('id,sku').in('id', productIds) : { data: [] },
        variantIds.length > 0 ? supabase.from('product_variants').select('id,sku').in('id', variantIds) : { data: [] },
      ]);
      const prodMap = new Map((prodsRes.data || []).map((p) => [p.id, p.sku]));
      const varMap = new Map((varsRes.data || []).map((v) => [v.id, v.sku]));
      trackingItems = trackingItems.map((i) => {
        const sku =
          i.sku ||
          i.variantSku ||
          i.variant_sku ||
          (i.variantId ? varMap.get(i.variantId) : null) ||
          (i.variant_id ? varMap.get(i.variant_id) : null) ||
          (i.productoId ? prodMap.get(i.productoId) : null) ||
          (i.producto_id ? prodMap.get(i.producto_id) : null) ||
          undefined;
        return sku ? { ...i, sku } : i;
      });
    }
  }

  return (
    <SiteShell>
      {esExito && <ClearCartOnPaid pedidoId={orderId} />}
      {debeMedirCompra && (
        <PurchaseTracking
          pedidoId={orderId}
          total={Number(pedido.total || 0)}
          items={trackingItems}
          sourceChannel={pedido.source_channel}
          paymentMethod={pedido.metodopago}
        />
      )}
      {!esExito && <PaymentReturnStage pedidoId={orderId} status={query.status} />}
      <PaymentReturnRefresh active={query.status === 'success' && !esExito} />
      <main className="pt-[100px] px-4 pb-16 max-w-[480px] mx-auto text-center">
        <span className="text-5xl mb-4 block">{esExito ? '✅' : '⏳'}</span>
        <h1 className="font-display font-bold text-xl text-white mb-2">
          {esExito ? '¡Pedido confirmado!' : 'Pedido en proceso'}
        </h1>
        <p className="text-sm text-muted mb-6">
          {esExito
            ? `Gracias ${pedido.nombre_cliente || 'por tu compra'}, tu pago fue acreditado y el pedido quedó registrado. Te enviaremos la confirmación y las actualizaciones de estado por los datos de contacto que ingresaste.`
            : query.status === 'success'
              ? '¡Gracias por tu compra! Mercado Pago informó el regreso a la tienda y estamos esperando la confirmación segura del pago. Esta página se actualizará automáticamente.'
              : ['failure', 'failed', 'cancelled', 'cancel'].includes(String(query.status || '').toLowerCase())
                ? 'El pago no quedó confirmado. Tu carrito y tus datos siguen guardados para que puedas intentarlo nuevamente.'
              : 'Estamos confirmando el estado de tu pago. Puedes volver a esta página; el pedido se actualizará desde el webhook de pago.'}
        </p>

        <div className="glass rounded-2xl p-5 mb-6 text-left">
          <p className="text-[10px] uppercase text-muted font-bold tracking-wider">ID Pedido</p>
          <p className="font-serif italic font-bold text-lg text-white mb-2">#{orderId.toUpperCase()}</p>
          <p className="text-sm text-neon font-bold">Total: ${Number(pedido.total || 0).toLocaleString('es-CL')}</p>
          {esExito && trackingId && <p className="text-sm text-white/80 mt-3">Código de seguimiento: <strong className="text-white">{trackingId}</strong></p>}
        </div>

        <div className="flex flex-col gap-2">
          {trackingId ? (
            <Link
              href={`/seguimiento?id=${encodeURIComponent(trackingId)}`}
              className="bg-neon text-[#020705] font-bold py-3 rounded-full text-sm hover:bg-white transition-all"
            >
              📍 Rastrear mi pedido
            </Link>
          ) : (
            <p className="text-sm text-white/60 py-2">{esExito ? 'El código de seguimiento se está preparando y aparecerá aquí.' : 'El seguimiento estará disponible cuando el pago quede confirmado.'}</p>
          )}
          <Link href="/" className="text-sm text-white/60 underline py-2">
            Volver a la tienda
          </Link>
          {!esExito && <Link href="/checkout" className="rounded-full border border-neon/40 px-4 py-2 text-sm font-bold text-neon">Intentar pagar nuevamente</Link>}
        </div>
      </main>
    </SiteShell>
  );
}
