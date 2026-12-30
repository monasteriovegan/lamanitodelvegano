'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { SiteShell } from '@/components/layout/SiteShell';
import { useCart } from '@/lib/cart/CartContext';
import { formatDeliveryDateLabel } from '@/lib/pricing/fechas';
import { christmasCartSavings } from '@/lib/catalog/christmas-specials';
import { trackContact, trackInitiateCheckout } from '@/lib/analytics/client';
import { captureStorefrontAttribution } from '@/lib/analytics/attribution';

const PENDING_CHECKOUT_KEY = 'lmv_pending_checkout';

function CheckoutContent() {
  const router = useRouter();
  const { items, subtotal, clearCart, replaceCart } = useCart();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const checkoutTracked = useRef(false);

  const [fulfillmentMethod, setFulfillmentMethod] = useState<'pickup' | 'app_delivery'>('pickup');
  const [comuna, setComuna] = useState('');
  const [fechaEntrega, setFechaEntrega] = useState('');
  const [deliveryDates, setDeliveryDates] = useState<string[]>([]);
  const [cuponCode, setCuponCode] = useState('');
  const [nombre, setNombre] = useState('');
  const [direccion, setDireccion] = useState('');
  const [telefono, setTelefono] = useState('');
  const [email, setEmail] = useState('');
  const [notas, setNotas] = useState('');
  const [attribution, setAttribution] = useState<Record<string, string>>({});

  useEffect(() => {
    const updateId = window.setTimeout(() => setAttribution(captureStorefrontAttribution()), 0);
    return () => window.clearTimeout(updateId);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cartId = params.get('recuperar');
    const exp = params.get('exp');
    const sig = params.get('sig');
    if (!cartId || !exp || !sig) return;
    const query = new URLSearchParams({ id: cartId, exp, sig });
    fetch(`/api/carrito/recuperar?${query}`, { cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No pudimos recuperar el pedido.');
        return data;
      })
      .then((data) => {
        if (data.paymentSession) {
          setRecoveryOrder(data.paymentSession);
          return;
        }
        if (Array.isArray(data.items)) replaceCart(data.items);
      })
      .catch((err) => setRecoveryError(err instanceof Error ? err.message : 'No pudimos restaurar el carrito.'))
      .finally(() => {
        params.delete('recuperar'); params.delete('exp'); params.delete('sig');
        window.history.replaceState({}, '', `${window.location.pathname}${params.size ? `?${params}` : ''}`);
      });
  }, [replaceCart]);

  useEffect(() => {
    if (items.length === 0 || checkoutTracked.current) return;
    checkoutTracked.current = true;
    trackInitiateCheckout({
      items: items.map((item) => ({ id: item.productoId, name: item.nombre, price: item.precio, quantity: item.qty })),
      value: subtotal,
    });
  }, [items, subtotal]);

  const [metodoPago, setMetodoPago] = useState<'mercadopago' | 'whatsapp'>('mercadopago');
  const [recoveryOrder, setRecoveryOrder] = useState<{ id: string; amount: number; paymentToken: string; date: string; hostedOnly?: boolean; statusOnly?: boolean } | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!items.length) return;
    const controller = new AbortController();
    const productIds = Array.from(new Set(items.map((item) => item.productoId))).join(',');
    fetch(`/api/checkout?productIds=${encodeURIComponent(productIds)}`, { signal: controller.signal, cache: 'no-store' })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('delivery_dates_failed')))
      .then((data) => {
        const dates = Array.isArray(data?.deliveryDates) ? data.deliveryDates.map(String) : [];
        setDeliveryDates(dates);
        setFechaEntrega((current) => dates.includes(current) ? current : '');
      })
      .catch((fetchError) => {
        if (fetchError?.name !== 'AbortError') setDeliveryDates([]);
      });
    return () => controller.abort();
  }, [items]);

  useEffect(() => {
    if (items.length === 0 || (!email && !telefono)) return;
    const timeoutId = setTimeout(() => {
      fetch('/api/carrito/guardar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: nombre || null,
          email: email || null,
          telefono: telefono || null,
          items,
          subtotal,
          attribution: captureStorefrontAttribution(),
        }),
      }).catch(() => {});
    }, 2000);
    return () => clearTimeout(timeoutId);
  }, [items, subtotal, nombre, email, telefono, attribution]);

  const totalEstimado = subtotal;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (items.length === 0) return;
    setLoading(true);
    setError(null);

    const resumeFingerprint = JSON.stringify({
      telefono: telefono.replace(/\D/g, ''),
      fulfillmentMethod,
      direccion: direccion.trim().toLocaleLowerCase('es-CL'),
      comuna: comuna.trim().toLocaleLowerCase('es-CL'),
      fechaEntrega,
      cuponCode: cuponCode.trim().toUpperCase(),
      items: items.map((item) => ({
        productoId: item.productoId,
        variantId: item.variantId || null,
        qty: item.qty,
        formato: item.formato || null,
        variedad: item.variedad || null,
        selections: item.selections?.map(({ optionValueId, quantity }) => ({ optionValueId, quantity })) || [],
      })),
    });
    let resumePedidoId: string | null = null;
    try {
      const pending = JSON.parse(sessionStorage.getItem(PENDING_CHECKOUT_KEY) || 'null');
      if (pending?.fingerprint === resumeFingerprint && pending?.pedidoId) resumePedidoId = String(pending.pedidoId);
    } catch {
      resumePedidoId = null;
    }

    try {
      const checkoutRes = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          idempotencyKey,
          resumePedidoId,
          cliente: { nombre, direccion, comuna, telefono, email },
          fulfillmentMethod,
          items: items.map((i) => ({
            productoId: i.productoId,
            variantId: i.variantId,
            qty: i.qty,
            selections: i.selections?.map(({ optionValueId, quantity }) => ({ optionValueId, quantity })),
            campaignTag: i.campaignTag,
            formato: i.formato,
            variedad: i.variedad,
            notas: i.notas || null,
          })),
          zonaId: null,
          fechaEntrega,
          cuponCode: cuponCode || null,
          metodoPago,
          notas: notas.trim() || null,
          attribution: captureStorefrontAttribution(),
        }),
      });

      const checkoutData = await checkoutRes.json();
      if (!checkoutRes.ok) {
        setError(checkoutData.error || 'No se pudo procesar el pedido.');
        setLoading(false);
        return;
      }

      const pedidoId = String(checkoutData.pedidoId);
      sessionStorage.setItem(PENDING_CHECKOUT_KEY, JSON.stringify({ pedidoId, fingerprint: resumeFingerprint }));

      if (metodoPago === 'whatsapp') {
        trackContact('whatsapp', {
          items: items.map((item) => ({ id: item.productoId, name: item.nombre, price: item.precio, quantity: item.qty })),
          value: checkoutData.total,
        });
        clearCart();
        const mensaje = encodeURIComponent(
          `Hola! Quiero confirmar mi pedido #${pedidoId.slice(0, 8).toUpperCase()} por $${Number(checkoutData.total).toLocaleString('es-CL')}`,
        );
        window.location.href = `https://wa.me/56990816124?text=${mensaje}`;
        return;
      }

      const pagoRes = await fetch('/api/pagos/mercadopago', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pedidoId, paymentToken: checkoutData.paymentToken }),
      });
      const pagoData = await pagoRes.json();

      if (!pagoRes.ok) {
        setError(pagoData.error || 'No se pudo iniciar el pago.');
        setLoading(false);
        return;
      }

      window.location.href = pagoData.init_point;
    } catch {
      setError('Error de conexión. Intenta de nuevo.');
      setLoading(false);
    }
  }

  if (items.length === 0 && !recoveryOrder && !recoveryError) {
    return (
      <SiteShell>
        <main className="pt-[100px] px-4 pb-16 text-center">
          <p className="text-muted text-sm mb-4">Tu carrito está vacío 🌱</p>
          <button onClick={() => router.push('/')} className="text-neon underline text-sm">Volver a la tienda</button>
        </main>
      </SiteShell>
    );
  }

  return (
    <SiteShell>
      <main className="pt-[100px] px-4 pb-16 max-w-[480px] mx-auto">
        <h1 className="font-display font-bold text-xl text-white mb-6">🛒 Finalizar pedido</h1>

        {recoveryError && <div role="alert" className="text-rojo p-4">{recoveryError} <a href="/contacto" className="underline">Contactar a la tienda</a></div>}
        {recoveryOrder && <section className="rounded-2xl border border-neon/40 p-4">
          <h2 className="font-bold text-white">Retoma tu pedido #{recoveryOrder.id}</h2>
          <p className="text-sm text-white/80 mt-2">Total confirmado: ${recoveryOrder.amount.toLocaleString('es-CL')} · Fecha: {formatDeliveryDateLabel(recoveryOrder.date)}</p>
          {error && <p role="alert" className="text-rojo my-2">{error}</p>}
          {recoveryOrder.statusOnly ? <a className="block mt-4 text-neon underline" href={`/pedido/${recoveryOrder.id}?status=pending`}>Revisar el estado del pago</a> : <div className="grid gap-3 mt-4">
            <button type="button" disabled={loading} className="border border-neon text-neon rounded-xl p-3" onClick={async () => {
              setLoading(true); setError(null);
              try {
                const response = await fetch('/api/pagos/mercadopago', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pedidoId: recoveryOrder.id, paymentToken: recoveryOrder.paymentToken }) });
                const data = await response.json();
                if (!response.ok || !data.init_point) throw new Error(data.error || 'No pudimos iniciar el pago.');
                window.location.href = data.init_point;
              } catch (err) { setError(err instanceof Error ? err.message : 'No pudimos iniciar el pago.'); setLoading(false); }
            }}>Continuar a Mercado Pago · tarjeta o cuenta</button>
          </div>}
          <p className="text-xs text-white/60 mt-3">Se conserva el mismo pedido; no se generará otro.</p>
        </section>}
        {!recoveryOrder && !recoveryError && <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <input type="hidden" data-testid="checkout-idempotency-key" value={idempotencyKey} readOnly />
          <div className="bg-white/[0.03] border border-[rgba(0,255,179,0.1)] rounded-xl p-4">
            <h2 className="text-sm font-bold text-white mb-3">¿Cómo recibirás tu pedido?</h2>
            <div className="mb-4 flex flex-col gap-2">
              {[
                { value: 'pickup', label: '🌱 Retiro en taller — Pudahuel — Gratis' },
                { value: 'app_delivery', label: '📱 Envío por aplicación — a coordinar' },
              ].map((option) => (
                <label key={option.value} className={`flex items-center gap-2 text-sm px-3 py-2.5 rounded-lg border cursor-pointer ${fulfillmentMethod === option.value ? 'border-neon bg-[rgba(0,255,179,0.05)] text-white' : 'border-white/10 text-white/60'}`}>
                  <input
                    type="radio"
                    name="fulfillmentMethod"
                    value={option.value}
                    checked={fulfillmentMethod === option.value}
                    onChange={() => setFulfillmentMethod(option.value as typeof fulfillmentMethod)}
                    className="accent-[#00ffb3]"
                  />
                  {option.label}
                </label>
              ))}
            </div>
            <h2 className="text-sm font-bold text-white mb-3">Tus datos</h2>
            <div className="flex flex-col gap-2.5">
              <input required placeholder="Nombre completo" value={nombre} onChange={(e) => setNombre(e.target.value)} className="bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white" />
              {fulfillmentMethod !== 'pickup' && <>
                <input required placeholder="Dirección para el envío por aplicación" value={direccion} onChange={(e) => setDireccion(e.target.value)} className="bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white" />
              </>}
              {fulfillmentMethod === 'app_delivery' && <>
                <input required placeholder="Comuna" value={comuna} onChange={(e) => setComuna(e.target.value)} className="bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white" />
              </>}
              <input required placeholder="Teléfono (con código país)" value={telefono} onChange={(e) => setTelefono(e.target.value)} className="bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white" />
              <input type="email" placeholder="Email (opcional, para tu confirmación)" value={email} onChange={(e) => setEmail(e.target.value)} className="bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white" />
            </div>
          </div>

          <div className="bg-white/[0.03] border border-[rgba(0,255,179,0.1)] rounded-xl p-4">
            <h2 className="text-sm font-bold text-white mb-3">Fecha para recibir tu pedido</h2>
            <select required value={fechaEntrega} onChange={(e) => setFechaEntrega(e.target.value)} className="w-full bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white">
              <option value="" className="bg-[#0d1e16]">— Selecciona fecha —</option>
              {deliveryDates.map((date) => <option key={date} value={date} className="bg-[#0d1e16]">{formatDeliveryDateLabel(date)}</option>)}
            </select>
            <p className="mt-3 text-xs text-white/70">{fulfillmentMethod === 'pickup'
              ? 'Retiras tu pedido en el taller en Pudahuel. Coordinaremos contigo el horario. El retiro es gratis.'
              : 'Coordinaremos el envío por aplicación (Uber, Rappi u otra) contigo. El costo de la aplicación se acuerda por separado.'}</p>
          </div>

          <div className="bg-white/[0.03] border border-[rgba(0,255,179,0.1)] rounded-xl p-4">
            <h2 className="text-sm font-bold text-white mb-3">Cupón de descuento (opcional)</h2>
            <input placeholder="Código de cupón" value={cuponCode} onChange={(e) => setCuponCode(e.target.value.toUpperCase())} className="w-full bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white" />
          </div>

          <div className="bg-white/[0.04] border border-[rgba(0,255,179,0.18)] rounded-xl p-4">
            <h2 className="text-sm font-bold text-white mb-1.5">¿Quieres agregar una nota a tu pedido? (opcional)</h2>
            <p className="text-xs text-white/55 mb-3">Puedes indicar cambios, sabores, restricciones, detalles de preparación o instrucciones para la entrega.</p>
            <textarea rows={3} maxLength={500} placeholder="Ej: 2 empanadas sin aceituna; postre de frambuesa; entregar después de las 18:00…" value={notas} onChange={(e) => setNotas(e.target.value)} className="w-full bg-white/5 border border-[rgba(0,255,179,0.25)] rounded-lg px-3 py-2.5 text-sm text-white resize-y outline-none focus:border-neon" />
            <div className="mt-1.5 text-right text-[10px] text-white/35">{notas.length}/500</div>
          </div>

          <div className="bg-white/[0.03] border border-[rgba(0,255,179,0.1)] rounded-xl p-4">
            <h2 className="text-sm font-bold text-white mb-3">Método de pago</h2>
            <div className="flex flex-col gap-2">
              {[
                { value: 'mercadopago', label: '🟦 Mercado Pago' },
                { value: 'whatsapp', label: '💬 Coordinar por WhatsApp' },
              ].map((opt) => (
                <label key={opt.value} className={`flex items-center gap-2 text-sm px-3 py-2.5 rounded-lg border cursor-pointer ${metodoPago === opt.value ? 'border-neon bg-[rgba(0,255,179,0.05)] text-white' : 'border-white/10 text-white/60'}`}>
                  <input type="radio" name="metodoPago" value={opt.value} checked={metodoPago === opt.value} onChange={() => setMetodoPago(opt.value as typeof metodoPago)} className="accent-[#00ffb3]" />
                  {opt.label}
                </label>
              ))}
            </div>
            {metodoPago === 'mercadopago' && <div className="mt-3 grid gap-2">
              <p className="text-xs text-white/80">Al continuar se abrirá el checkout seguro de Mercado Pago. Allí puedes pagar con tarjeta de débito o crédito sin crear una cuenta, o usar tu cuenta si prefieres.</p>
            </div>}
          </div>

          {error && <div className="bg-[rgba(239,68,68,0.1)] border border-[rgba(239,68,68,0.3)] text-rojo text-sm rounded-xl p-3">{error}</div>}

          <div className="bg-white/5 rounded-xl p-4">
            {christmasCartSavings(items) > 0 && <div className="mb-2 flex items-center justify-between text-xs text-neon font-bold"><span>Ahorro extras navideños (20%)</span><span>−${christmasCartSavings(items).toLocaleString('es-CL')}</span></div>}
            <div className="mb-2 flex items-center justify-between text-xs"><span className="text-muted">Entrega</span><span className="text-neon">{fulfillmentMethod === 'pickup' ? 'Retiro en Pudahuel, gratis' : 'Aplicación a coordinar'}</span></div>
            <div className="flex items-center justify-between border-t border-white/10 pt-3"><span className="text-sm text-muted">Total estimado*</span><span className="font-display font-bold text-xl text-neon">${totalEstimado.toLocaleString('es-CL')}</span></div>
          </div>
          <p className="text-[10px] text-muted -mt-2">*El total final (con cupón aplicado) se confirma de forma segura en el servidor antes de procesar el pago.</p>

          <button type="submit" disabled={loading || deliveryDates.length === 0} className="w-full bg-neon text-[#020705] font-bold py-3.5 rounded-full text-sm shadow-[0_0_15px_rgba(0,255,179,0.4)] hover:bg-white transition-all disabled:opacity-50">
            {loading ? 'Procesando...' : metodoPago === 'mercadopago' ? 'Continuar a Mercado Pago →' : 'Confirmar pedido →'}
          </button>
        </form>}
      </main>
    </SiteShell>
  );
}

export const dynamic = 'force-dynamic';

export default function CheckoutPage() {
  return <CheckoutContent />;
}
