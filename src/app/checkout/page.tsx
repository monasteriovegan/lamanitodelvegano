'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Script from 'next/script';
import { SiteShell } from '@/components/layout/SiteShell';
import { useCart } from '@/lib/cart/CartContext';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import type { Zona } from '@/types/domain';
import { formatDeliveryDateLabel } from '@/lib/pricing/fechas';
import { christmasCartSavings, christmasShippingIncluded } from '@/lib/catalog/christmas-specials';
import { trackContact, trackInitiateCheckout } from '@/lib/analytics/client';
import { captureStorefrontAttribution } from '@/lib/analytics/attribution';

type CardController = { unmount?: () => Promise<void> | void };
type MercadoPagoSDK = { bricks: () => { create: (type: string, id: string, settings: Record<string, unknown>) => Promise<CardController> } };
declare global { interface Window { MercadoPago?: new (key: string, options?: { locale?: string }) => MercadoPagoSDK } }
const PUBLIC_KEY = process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY;
const PENDING_CHECKOUT_KEY = 'lmv_pending_checkout';
const FREE_SHIPPING_MINIMUM = 50_000;

function CheckoutContent() {
  const router = useRouter();
  const { items, subtotal, clearCart, replaceCart } = useCart();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const checkoutTracked = useRef(false);

  const [fulfillmentMethod, setFulfillmentMethod] = useState<'delivery' | 'pickup' | 'app_delivery'>('pickup');
  const [zonas, setZonas] = useState<Zona[]>([]);
  const [zonaId, setZonaId] = useState('');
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
  const [mpMode, setMpMode] = useState<'card' | 'account'>(PUBLIC_KEY ? 'card' : 'account');
  const [recoveryOrder, setRecoveryOrder] = useState<{ id: string; amount: number; paymentToken: string; date: string; hostedOnly?: boolean; statusOnly?: boolean } | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [cardSession, setCardSession] = useState<{ id: string; amount: number; paymentToken: string } | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const [cardReady, setCardReady] = useState(false);
  const brickRef = useRef<CardController | null>(null);
  const cardSubmissionRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase
      .from('zonas')
      .select('id, nombre, comunas, precio')
      .then(({ data, error: zonesError }) => {
        if (zonesError) {
          console.error('checkout_zones_load_failed', zonesError.message);
          return;
        }
        setZonas((data as Zona[]) || []);
      });
  }, []);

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

  useEffect(() => {
    if (!cardSession || !PUBLIC_KEY || !sdkReady || !window.MercadoPago) return;
    let cancelled = false;
    setCardReady(false);
    const brick = new window.MercadoPago(PUBLIC_KEY, { locale: 'es-CL' }).bricks();
    brick.create('cardPayment', 'cardPaymentBrick_container', {
      initialization: { amount: cardSession.amount, payer: { email } },
      customization: { visual: { style: { theme: 'dark' } }, texts: { formSubmit: 'Pagar con tarjeta' } },
      callbacks: {
        onReady: () => { if (!cancelled) setCardReady(true); },
        onError: () => { if (!cancelled) setError('No se pudo cargar el formulario de tarjeta.'); },
        onSubmit: async (cardData: Record<string, unknown>) => {
          if (cardSubmissionRef.current) throw new Error('payment_in_progress');
          cardSubmissionRef.current = true;
          setLoading(true);
          setError(null);
          try {
            const response = await fetch('/api/pagos/mercadopago/card', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ pedidoId: cardSession.id, paymentToken: cardSession.paymentToken, cardData }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'No se pudo confirmar el pago. Revisa el estado antes de reintentar.');
            // The confirmation page only renders success/Purchase once the signed webhook confirms paid.
            router.push(`/pedido/${cardSession.id}?status=${data.status === 'approved' ? 'success' : 'pending'}`);
          } catch (err) {
            cardSubmissionRef.current = false;
            setLoading(false);
            setError(err instanceof Error ? err.message : 'No se pudo confirmar el pago.');
            throw err;
          }
        },
      },
    }).then((controller) => {
      if (cancelled) void controller.unmount?.();
      else brickRef.current = controller;
    }).catch(() => { if (!cancelled) setError('No se pudo cargar el formulario de tarjeta.'); });
    return () => { cancelled = true; void brickRef.current?.unmount?.(); brickRef.current = null; };
  }, [cardSession, sdkReady, email, router]);

  const zonaSeleccionada = zonas.find((zona) => zona.id === zonaId);
  const comunasDisponibles = String(zonaSeleccionada?.comunas || '')
    .split(',')
    .map((comunaDisponible) => comunaDisponible.trim())
    .filter(Boolean);
  const despachoGratisEnZona = (selectedZonaId: string) => subtotal >= FREE_SHIPPING_MINIMUM
    || christmasShippingIncluded(items.map((item) => item.productoId), selectedZonaId);
  const envioGratis = zonaId ? despachoGratisEnZona(zonaId) : subtotal >= FREE_SHIPPING_MINIMUM;
  const costoDespachoEstimado = fulfillmentMethod === 'delivery' && !envioGratis
    ? Number(zonaSeleccionada?.precio || 0)
    : 0;
  const totalEstimado = subtotal + costoDespachoEstimado;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (items.length === 0 || cardSession) return;
    setLoading(true);
    setError(null);

    const resumeFingerprint = JSON.stringify({
      telefono: telefono.replace(/\D/g, ''),
      fulfillmentMethod,
      direccion: direccion.trim().toLocaleLowerCase('es-CL'),
      comuna: comuna.trim().toLocaleLowerCase('es-CL'),
      zonaId: fulfillmentMethod === 'delivery' ? zonaId : '',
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
          zonaId: fulfillmentMethod === 'delivery' ? zonaId || null : null,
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

      if (mpMode === 'card') {
        if (!checkoutData.paymentToken || !PUBLIC_KEY) {
          setError('No se pudo iniciar el formulario de tarjeta. Puedes elegir Cuenta Mercado Pago y continuar.');
          setLoading(false);
          return;
        }
        setCardSession({ id: pedidoId, amount: Number(checkoutData.total), paymentToken: checkoutData.paymentToken });
        setLoading(false);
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

  if (items.length === 0 && !recoveryOrder && !recoveryError && !cardSession) {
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
      {cardSession && <Script id="mp-card-sdk" src="https://sdk.mercadopago.com/js/v2" strategy="afterInteractive" onReady={() => setSdkReady(true)} onError={() => setError('No pudimos cargar Mercado Pago. Revisa tu conexión.')} />}
      <main className="pt-[100px] px-4 pb-16 max-w-[480px] mx-auto">
        <h1 className="font-display font-bold text-xl text-white mb-6">🛒 Finalizar pedido</h1>

        {recoveryError && <div role="alert" className="text-rojo p-4">{recoveryError} <a href="/contacto" className="underline">Contactar a la tienda</a></div>}
        {recoveryOrder && !cardSession && <section className="rounded-2xl border border-neon/40 p-4">
          <h2 className="font-bold text-white">Retoma tu pedido #{recoveryOrder.id}</h2>
          <p className="text-sm text-white/80 mt-2">Total confirmado: ${recoveryOrder.amount.toLocaleString('es-CL')} · Fecha: {formatDeliveryDateLabel(recoveryOrder.date)}</p>
          {error && <p role="alert" className="text-rojo my-2">{error}</p>}
          {recoveryOrder.statusOnly ? <a className="block mt-4 text-neon underline" href={`/pedido/${recoveryOrder.id}?status=pending`}>Revisar el estado del pago</a> : <div className="grid gap-3 mt-4">
            {PUBLIC_KEY && !recoveryOrder.hostedOnly && <button type="button" disabled={loading} className="bg-neon text-[#020705] font-bold rounded-xl p-3" onClick={() => setCardSession(recoveryOrder)}>Pagar con tarjeta sin cuenta Mercado Pago</button>}
            <button type="button" disabled={loading} className="border border-neon text-neon rounded-xl p-3" onClick={async () => {
              setLoading(true); setError(null);
              try {
                const response = await fetch('/api/pagos/mercadopago', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pedidoId: recoveryOrder.id, paymentToken: recoveryOrder.paymentToken }) });
                const data = await response.json();
                if (!response.ok || !data.init_point) throw new Error(data.error || 'No pudimos iniciar el pago.');
                window.location.href = data.init_point;
              } catch (err) { setError(err instanceof Error ? err.message : 'No pudimos iniciar el pago.'); setLoading(false); }
            }}>Pagar con mi cuenta Mercado Pago</button>
          </div>}
          <p className="text-xs text-white/60 mt-3">Se conserva el mismo pedido; no se generará otro.</p>
        </section>}
        {!cardSession && !recoveryOrder && !recoveryError && <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <input type="hidden" data-testid="checkout-idempotency-key" value={idempotencyKey} readOnly />
          <div className="bg-white/[0.03] border border-[rgba(0,255,179,0.1)] rounded-xl p-4">
            <h2 className="text-sm font-bold text-white mb-3">¿Cómo recibirás tu pedido?</h2>
            <div className="mb-4 flex flex-col gap-2">
              {[
                { value: 'delivery', label: '🚚 Despacho propio — tarifa por zona' },
                { value: 'pickup', label: '🌱 Retiro en taller — Gratis' },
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
                <input required placeholder={fulfillmentMethod === 'delivery' ? 'Dirección de despacho' : 'Dirección para el envío por aplicación'} value={direccion} onChange={(e) => setDireccion(e.target.value)} className="bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white" />
              </>}
              {fulfillmentMethod === 'app_delivery' && <>
                <input required placeholder="Comuna" value={comuna} onChange={(e) => setComuna(e.target.value)} className="bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white" />
              </>}
              <input required placeholder="Teléfono (con código país)" value={telefono} onChange={(e) => setTelefono(e.target.value)} className="bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white" />
              <input type="email" required={metodoPago === 'mercadopago' && mpMode === 'card'} placeholder={metodoPago === 'mercadopago' && mpMode === 'card' ? 'Email (necesario para pagar con tarjeta)' : 'Email (opcional, para puntos de fidelidad)'} value={email} onChange={(e) => setEmail(e.target.value)} className="bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white" />
            </div>
          </div>

          <div className="bg-white/[0.03] border border-[rgba(0,255,179,0.1)] rounded-xl p-4">
            <h2 className="text-sm font-bold text-white mb-3">Fecha para recibir tu pedido</h2>
            <select required value={fechaEntrega} onChange={(e) => setFechaEntrega(e.target.value)} className="w-full bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white">
              <option value="" className="bg-[#0d1e16]">— Selecciona fecha —</option>
              {deliveryDates.map((date) => <option key={date} value={date} className="bg-[#0d1e16]">{formatDeliveryDateLabel(date)}</option>)}
            </select>
            {fulfillmentMethod === 'delivery' && <div className="mt-3 flex flex-col gap-2.5">
              <select required value={zonaId} onChange={(event) => { setZonaId(event.target.value); setComuna(''); }} className="w-full bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white">
                <option value="" className="bg-[#0d1e16]">— Selecciona tu zona de despacho —</option>
                {zonas.map((zona) => <option key={zona.id} value={zona.id} className="bg-[#0d1e16]">{zona.nombre} — {despachoGratisEnZona(zona.id) ? 'Gratis' : `$${Number(zona.precio || 0).toLocaleString('es-CL')}`}</option>)}
              </select>
              <select required disabled={!zonaId} value={comuna} onChange={(event) => setComuna(event.target.value)} className="w-full bg-white/5 border border-[rgba(0,255,179,0.2)] rounded-lg px-3 py-2.5 text-sm text-white disabled:opacity-50">
                <option value="" className="bg-[#0d1e16]">— Selecciona tu comuna —</option>
                {comunasDisponibles.map((comunaDisponible) => <option key={comunaDisponible} value={comunaDisponible} className="bg-[#0d1e16]">{comunaDisponible}</option>)}
              </select>
            </div>}
            <p className="mt-3 text-xs text-white/70">{fulfillmentMethod === 'pickup'
              ? 'Retiras tu pedido en el taller. Coordinaremos contigo el horario. El retiro es gratis.'
              : fulfillmentMethod === 'delivery'
                ? `El despacho propio se cobra según la zona${envioGratis ? '; este pedido queda gratis desde $50.000 en productos.' : '.'}`
                : 'Coordinaremos el envío por aplicación contigo. El costo de la aplicación se acuerda por separado.'}</p>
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
              {PUBLIC_KEY && <label className="flex items-center gap-2 text-xs text-white"><input type="radio" name="mpMode" checked={mpMode === 'card'} onChange={() => setMpMode('card')} /> Tarjeta de débito o crédito (sin cuenta Mercado Pago)</label>}
              <label className="flex items-center gap-2 text-xs text-white"><input type="radio" name="mpMode" checked={mpMode === 'account'} onChange={() => setMpMode('account')} /> Ir a Mercado Pago y pagar con mi cuenta</label>
              <p className="text-xs text-white/60">Tu pago se procesa de forma segura con Mercado Pago.</p>
            </div>}
          </div>

          {error && <div className="bg-[rgba(239,68,68,0.1)] border border-[rgba(239,68,68,0.3)] text-rojo text-sm rounded-xl p-3">{error}</div>}

          <div className="bg-white/5 rounded-xl p-4">
            {christmasCartSavings(items) > 0 && <div className="mb-2 flex items-center justify-between text-xs text-neon font-bold"><span>Ahorro extras navideños (20%)</span><span>−${christmasCartSavings(items).toLocaleString('es-CL')}</span></div>}
            <div className="mb-2 flex items-center justify-between text-xs"><span className="text-muted">Entrega</span><span className="text-neon">{fulfillmentMethod === 'pickup' ? 'Retiro gratis' : fulfillmentMethod === 'app_delivery' ? 'Aplicación a coordinar' : !zonaSeleccionada ? 'Selecciona una zona' : costoDespachoEstimado ? `$${costoDespachoEstimado.toLocaleString('es-CL')}` : 'Despacho gratis'}</span></div>
            <div className="flex items-center justify-between border-t border-white/10 pt-3"><span className="text-sm text-muted">Total estimado*</span><span className="font-display font-bold text-xl text-neon">${totalEstimado.toLocaleString('es-CL')}</span></div>
          </div>
          <p className="text-[10px] text-muted -mt-2">*El total final (con cupón aplicado) se confirma de forma segura en el servidor antes de procesar el pago.</p>

          <button type="submit" disabled={loading || deliveryDates.length === 0} className="w-full bg-neon text-[#020705] font-bold py-3.5 rounded-full text-sm shadow-[0_0_15px_rgba(0,255,179,0.4)] hover:bg-white transition-all disabled:opacity-50">
            {loading ? 'Procesando...' : metodoPago === 'mercadopago' ? (mpMode === 'card' ? 'Continuar al pago con tarjeta →' : 'Ir a Mercado Pago →') : 'Confirmar pedido →'}
          </button>
        </form>}
        {cardSession && <section className="mt-4 bg-white/[0.03] border border-[rgba(0,255,179,0.15)] rounded-xl p-4">
          <h2 className="text-sm font-bold text-white mb-2">💳 Pago con tarjeta</h2>
          <p className="text-sm text-white mb-2">Total confirmado: ${cardSession.amount.toLocaleString('es-CL')}</p>
          <p className="text-xs text-white/70 mb-3">No necesitas iniciar sesión en Mercado Pago. Los datos de tu tarjeta los procesa Mercado Pago; la tienda no los almacena.</p>
          {error && <p role="alert" className="text-sm text-rojo mb-3">{error}</p>}
          {!cardReady && <p className="text-xs text-white/60">Cargando formulario seguro…</p>}
          <div id="cardPaymentBrick_container" />
          {loading && <p className="text-xs text-white/60">Confirmando pago. No cierres ni vuelvas a pagar.</p>}
          <button type="button" disabled={loading} onClick={() => { setCardSession(null); setError(null); }} className="mt-3 text-xs text-neon underline">Volver a los datos del pedido</button>
        </section>}
      </main>
    </SiteShell>
  );
}

export const dynamic = 'force-dynamic';

export default function CheckoutPage() {
  return <CheckoutContent />;
}
