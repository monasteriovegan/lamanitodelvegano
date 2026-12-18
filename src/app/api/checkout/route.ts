import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { calcularPedido, type CatalogCheckoutRequest } from '@/lib/pricing/calcular-pedido';
import { activeDeliveryDates } from '@/lib/pricing/fechas';
import { validarPin } from '@/lib/pricing/fidelidad';
import { enviarEmail } from '@/lib/email/resend';
import { plantillaConfirmacionPedido } from '@/lib/email/templates';
import type { Pedido } from '@/types/domain';
import { BusinessRepository } from '@/lib/repositories/business-repository';
import { CustomerRepository } from '@/lib/repositories/customers-repository';
import { OrderRepository } from '@/lib/repositories/orders-repository';
import { getSchemaCapabilities } from '@/lib/repositories/schema-capabilities';
import { verifyCheckoutSchemaReady } from '@/lib/repositories/checkout-schema-readiness';
import { getDeliveryDateBlock } from '@/lib/orders/delivery-date';
import { recordCheckoutStage } from '@/lib/checkout/tracing';
import { normalizePhone } from '@/lib/messaging/normalize';

type ProductionCheckoutRequest = CatalogCheckoutRequest & {
  fulfillmentMethod?: 'delivery' | 'pickup';
  cliente: CatalogCheckoutRequest['cliente'] & { comuna?: string };
  fechaEntrega?: string | null;
  resumePedidoId?: string | number | null;
  carritoId?: string | null;
  checkoutSessionId?: string | null;
};

async function validDeliveryDates(productIds: string[]) {
  const db = createSupabaseServiceClient();
  const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
  if (!uniqueIds.length) return [];

  const { data, error } = await db
    .from('productos')
    .select('id')
    .in('id', uniqueIds)
    .eq('activo', true);
  if (error) throw error;
  if ((data || []).length !== uniqueIds.length) return [];
  const business = await new BusinessRepository(db).requireDefault();
  const candidateDates = activeDeliveryDates();
  if (!candidateDates.length) return [];

  const { data: blockedRows, error: blockedError } = await db
    .from('blocked_delivery_dates')
    .select('date')
    .eq('business_unit_id', business.id)
    .in('date', candidateDates);
  if (blockedError) throw blockedError;
  const blocked = new Set((blockedRows || []).map((row: any) => String(row.date)));
  return candidateDates.filter((date) => !blocked.has(date));
}

function normalizedResumeItems(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw.map((item: any) => ({
    productoId: String(item?.productoId || item?.product_id || ''),
    qty: Number(item?.qty || item?.quantity || 0),
    precio: Number(item?.precio || item?.unit_price || item?.price || 0),
    formato: String(item?.formato || ''),
    variedad: String(item?.variedad || ''),
    sku: String(item?.sku || ''),
  })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

async function resumeCheckoutOrder(
  db: ReturnType<typeof createSupabaseServiceClient>,
  input: {
    resumePedidoId: unknown;
    businessUnitId: string;
    customerId: string;
    total: number;
    items: unknown[];
    shippingZoneId: string | null;
    deliveryDate: string;
    paymentMethod: string;
  },
) {
  const pedidoId = Number(input.resumePedidoId);
  if (!Number.isInteger(pedidoId) || pedidoId <= 0) return null;

  const { data: existing, error } = await db
    .from('pedidos')
    .select('id,business_unit_id,customer_id,items,total,payment_status,source_channel,fecha_entrega,shipping_zone_id,metodopago')
    .eq('id', pedidoId)
    .maybeSingle();
  if (error) throw error;
  if (!existing) return null;

  const sameOrder = String(existing.business_unit_id || '') === input.businessUnitId
    && String(existing.customer_id || '') === input.customerId
    && String(existing.source_channel || '') === 'web'
    && String(existing.payment_status || '') === 'pending'
    && Number(existing.total || 0) === Math.round(input.total)
    && String(existing.shipping_zone_id || '') === String(input.shippingZoneId || '')
    && String(existing.fecha_entrega || '') === input.deliveryDate
    && JSON.stringify(normalizedResumeItems(existing.items)) === JSON.stringify(normalizedResumeItems(input.items));

  if (!sameOrder) return null;

  const { data: updated, error: updateError } = await db
    .from('pedidos')
    .update({
      metodopago: input.paymentMethod,
      estado: input.paymentMethod === 'whatsapp' ? 'WhatsApp' : 'Pendiente',
      updated_at: new Date().toISOString(),
    })
    .eq('id', pedidoId)
    .eq('payment_status', 'pending')
    .select('id')
    .single();
  if (updateError) throw updateError;
  return updated ? { id: String(updated.id) } : null;
}

async function associateCartWithOrder(
  db: ReturnType<typeof createSupabaseServiceClient>,
  input: {
    cartId?: string | null;
    orderId: number;
    email?: string | null;
    phone?: string | null;
  },
) {
  const normalizedEmail = String(input.email || '').trim().toLowerCase();
  const normalizedPhone = normalizePhone(String(input.phone || ''));
  const recentSince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  let cart: { id: string; order_id?: number | null } | null = null;

  if (input.cartId && /^[0-9a-f-]{36}$/i.test(input.cartId)) {
    const { data, error } = await db
      .from('carritos_abandonados')
      .select('id,order_id,email,telefono')
      .eq('id', input.cartId)
      .eq('recuperado', false)
      .maybeSingle();
    if (error) throw error;
    const sameContact = Boolean(data && (normalizedEmail || normalizedPhone) && (
      (Boolean(normalizedEmail) && Boolean(data.email) && String(data.email).trim().toLowerCase() === normalizedEmail)
      || (Boolean(normalizedPhone) && Boolean(data.telefono) && normalizePhone(String(data.telefono)) === normalizedPhone)
    ));
    if (sameContact && data && !data.order_id) cart = data;
    if (data?.order_id === input.orderId) cart = data;
  }

  if (!cart && normalizedEmail) {
    const { data, error } = await db
      .from('carritos_abandonados')
      .select('id,order_id')
      .eq('email', normalizedEmail)
      .eq('recuperado', false)
      .is('order_id', null)
      .gte('last_activity_at', recentSince)
      .order('last_activity_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    cart = data;
  }
  if (!cart && normalizedPhone) {
    const { data, error } = await db
      .from('carritos_abandonados')
      .select('id,order_id')
      .eq('telefono', normalizedPhone)
      .eq('recuperado', false)
      .is('order_id', null)
      .gte('last_activity_at', recentSince)
      .order('last_activity_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    cart = data;
  }

  if (!cart) return null;
  const { error } = await db
    .from('carritos_abandonados')
    .update({ order_id: input.orderId, last_activity_at: new Date().toISOString() })
    .eq('id', cart.id)
    .eq('recuperado', false)
    .is('order_id', null);
  if (error) throw error;
  return cart.id;
}

export async function GET(req: NextRequest) {
  const ids = String(req.nextUrl.searchParams.get('productIds') || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 50);
  if (!ids.length) return NextResponse.json({ deliveryDates: [] });
  try {
    return NextResponse.json({ deliveryDates: await validDeliveryDates(ids) });
  } catch {
    return NextResponse.json({ error: 'No se pudieron cargar las fechas de entrega.' }, { status: 500 });
  }
}

/**
 * Único punto de entrada para crear un pedido. Recalcula TODO server-side
 * contra la base de datos real antes de guardar — el cliente solo manda
 * intenciones (IDs, cantidades), nunca precios ni totales.
 *
 * El checkout permanece fail-closed, pero la habilitación ya no depende de
 * un flag manual: el servicio verifica el schema real de producción mediante
 * checkout_schema_ready_v2 antes de cualquier cálculo o escritura.
 */
export async function POST(req: NextRequest) {
  const body: ProductionCheckoutRequest = await req.json();
  const idempotencyKey = req.headers.get('Idempotency-Key') || body.idempotencyKey;
  const comuna = String(body.cliente?.comuna || '').trim();
  const fechaEntrega = String(body.fechaEntrega || '').trim();
  const fulfillmentMethod = body.fulfillmentMethod === 'pickup' ? 'pickup' : 'delivery';
  const paymentMethod = String(body.metodoPago || '').trim().toLowerCase();

  const needsDeliveryDetails = fulfillmentMethod === 'delivery';
  if (!body.cliente?.nombre || !body.cliente?.telefono || !idempotencyKey
    || (needsDeliveryDetails && (!body.cliente?.direccion || !comuna || !fechaEntrega))) {
    return NextResponse.json({ error: 'Faltan datos del cliente o de la entrega.' }, { status: 400 });
  }
  if (!['mercadopago', 'whatsapp', 'flow'].includes(paymentMethod)) {
    return NextResponse.json({ error: 'Método de pago inválido.' }, { status: 400 });
  }

  const supabase = createSupabaseServiceClient();
  const schemaReady = await verifyCheckoutSchemaReady(supabase);
  if (!schemaReady) {
    return NextResponse.json(
      {
        error: 'Checkout temporalmente bloqueado hasta aplicar y verificar el schema reconciliado.',
        code: 'SCHEMA_MIGRATION_REQUIRED',
      },
      { status: 503 },
    );
  }

  // Flow is controlled from the persisted integration configuration. When it is
  // disabled or incomplete we fail before creating/updating customers or orders,
  // so a hidden/old client cannot leave a dead pending order behind.
  if (paymentMethod === 'flow') {
    const { data: flowConfig, error: flowConfigError } = await supabase
      .from('integraciones_secretas')
      .select('flow_enabled,flow_api_key,flow_secret_key')
      .eq('id', 'global')
      .maybeSingle();
    const flowReady = !flowConfigError
      && Boolean(flowConfig?.flow_enabled)
      && Boolean(String(flowConfig?.flow_api_key || '').trim())
      && Boolean(String(flowConfig?.flow_secret_key || '').trim());
    if (!flowReady) {
      return NextResponse.json({ error: 'Flow está temporalmente desactivado.' }, { status: 503 });
    }
  }

  const capabilities = getSchemaCapabilities();
  const business = await new BusinessRepository(supabase).requireDefault();
  const checkoutSessionId = String(body.checkoutSessionId || idempotencyKey).slice(0, 120);
  await recordCheckoutStage(supabase, {
    businessUnitId: business.id,
    stage: 'checkout_submitted',
    eventId: `checkout_submitted:${idempotencyKey}`,
    sessionId: checkoutSessionId,
    metadata: { fulfillment_method: fulfillmentMethod, payment_method: paymentMethod },
  });

  if (needsDeliveryDetails) {
    const deliveryBlock = await getDeliveryDateBlock(supabase, business.id, fechaEntrega);
    if (deliveryBlock.blocked) {
      return NextResponse.json(
        { error: deliveryBlock.reason || 'La fecha de entrega seleccionada ya no está disponible.' },
        { status: 400 },
      );
    }

    const allowedDates = await validDeliveryDates((body.items || []).map((item) => item.productoId));
    if (!allowedDates.includes(fechaEntrega)) {
      return NextResponse.json({ error: 'La fecha de entrega seleccionada ya no está disponible.' }, { status: 400 });
    }
  }

  if (needsDeliveryDetails) {
    if (!body.zonaId) {
      return NextResponse.json({ error: 'Selecciona una zona de despacho.' }, { status: 400 });
    }
    const { data: selectedZone, error: zoneError } = await supabase
      .from('zonas')
      .select('id,comunas,precio')
      .eq('id', body.zonaId)
      .maybeSingle();
    if (zoneError) throw zoneError;
    if (!selectedZone) return NextResponse.json({ error: 'Zona de despacho inválida.' }, { status: 400 });
    const zoneCommunes = String(selectedZone.comunas || '')
      .split(',')
      .map((item) => item.trim().toLocaleLowerCase('es-CL'))
      .filter(Boolean);
    if (zoneCommunes.length && !zoneCommunes.includes(comuna.toLocaleLowerCase('es-CL'))) {
      return NextResponse.json({ error: 'La comuna no corresponde a la zona de despacho seleccionada.' }, { status: 400 });
    }
  }

  const calculo = await calcularPedido({ ...body, zonaId: needsDeliveryDetails ? body.zonaId : null }, business.id);
  if (!calculo.ok) {
    return NextResponse.json({ error: calculo.error }, { status: 400 });
  }

  let descuentoFidelidad = 0;
  let puntosCanjeados = 0;

  if (body.canjearPuntos && body.pinFidelidad) {
    const pinCheck = await validarPin(body.cliente.email, body.cliente.telefono, body.pinFidelidad);
    if (!pinCheck.ok) {
      return NextResponse.json({ error: pinCheck.error }, { status: 400 });
    }
    const { consultarPuntosCliente } = await import('@/lib/pricing/fidelidad');
    const puntos = await consultarPuntosCliente(body.cliente.email, body.cliente.telefono);
    if (puntos.ok && puntos.puntosDisponibles > 0) {
      const { data: ajustesRow } = await supabase.from('ajustes').select('data').eq('id', 'global').maybeSingle();
      const valorPunto = ajustesRow?.data?.valorPunto || 100;
      puntosCanjeados = puntos.puntosDisponibles;
      descuentoFidelidad = puntosCanjeados * valorPunto;
    }
  }

  const totalConFidelidad = Math.max(
    0,
    (calculo.subtotal || 0) + (calculo.costoEnvio || 0) - (calculo.descuentoCupon || 0) - descuentoFidelidad,
  );

  const customerRepository = new CustomerRepository(supabase, capabilities);
  const customer = await customerRepository.upsertCheckoutContact(business.id, {
    email: body.cliente.email,
    phone: body.cliente.telefono,
    nombre: body.cliente.nombre,
    direccion: needsDeliveryDetails ? body.cliente.direccion : null,
    comuna,
  });

  const itemsFinales = [...(calculo.itemsResueltos || [])];
  if (calculo.cuponValido?.tipo === 'regalo') {
    itemsFinales.push({
      productoId: `gift_${Date.now()}`,
      nombre: `${calculo.cuponValido.code} 🎁 (Regalo)`,
      precio: 0,
      qty: 1,
      emoji: '🎁',
    });
  }

  const resumed = await resumeCheckoutOrder(supabase, {
    resumePedidoId: body.resumePedidoId,
    businessUnitId: business.id,
    customerId: customer.id,
    total: totalConFidelidad,
    items: itemsFinales,
    shippingZoneId: needsDeliveryDetails ? body.zonaId : null,
    deliveryDate: fechaEntrega,
    paymentMethod,
  });

  const pedido = resumed || await new OrderRepository(supabase, capabilities).createTransactionalCheckout({
    idempotencyKey,
    businessUnitId: business.id,
    customerId: customer.id,
    customerEmail: customer.email || null,
    customerName: body.cliente.nombre,
    customerPhone: customer.phone || body.cliente.telefono,
    address: needsDeliveryDetails ? body.cliente.direccion || null : null,
    comuna: needsDeliveryDetails ? comuna : null,
    items: itemsFinales,
    total: totalConFidelidad,
    paymentMethod,
    shippingCost: calculo.costoEnvio || 0,
    shippingZoneId: needsDeliveryDetails ? body.zonaId : null,
    shippingZoneName: needsDeliveryDetails ? calculo.zonaNombre || null : 'Retiro en punto acordado',
    loyaltyDiscount: descuentoFidelidad,
    loyaltyPointsRedeemed: puntosCanjeados,
    discountTotal: (calculo.descuentoCupon || 0) + descuentoFidelidad,
    stockItems: calculo.itemsResueltos || [],
    attribution: body.attribution || {},
    notes: body.notas || null,
  });

  // The existing checkout RPC writes p_address back to the CRM contact. A pickup
  // order has no shipping address, so restore a previously saved address rather
  // than clearing the customer's profile.
  if (!needsDeliveryDetails && customer.direccion) {
    const { error: addressRestoreError } = await supabase
      .from('omnichannel_contacts')
      .update({ direccion: customer.direccion })
      .eq('id', customer.id)
      .eq('business_unit_id', business.id);
    if (addressRestoreError) throw addressRestoreError;
  }

  const { error: deliveryDetailsError } = await supabase
    .from('pedidos')
    .update({
      fecha_entrega: needsDeliveryDetails ? fechaEntrega : null,
      notas: body.notas?.trim() || null,
      comuna: needsDeliveryDetails ? comuna : null,
      direccion: needsDeliveryDetails ? body.cliente.direccion : null,
    })
    .eq('id', Number(pedido.id));
  if (deliveryDetailsError) throw deliveryDetailsError;

  const carritoId = await associateCartWithOrder(supabase, {
    cartId: body.carritoId,
    orderId: Number(pedido.id),
    email: body.cliente.email,
    phone: body.cliente.telefono,
  });
  await recordCheckoutStage(supabase, {
    businessUnitId: business.id,
    stage: resumed ? 'order_resumed' : 'order_created',
    eventId: `${resumed ? 'order_resumed' : 'order_created'}:${pedido.id}:${idempotencyKey}`,
    sessionId: checkoutSessionId,
    cartId: carritoId,
    orderId: Number(pedido.id),
    customerId: customer.id,
    metadata: { payment_method: paymentMethod, total: totalConFidelidad },
  });

  if (!resumed && body.cliente.email) {
    const { data: orderTracking } = await supabase
      .from('pedidos')
      .select('tracking_number')
      .eq('id', Number(pedido.id))
      .maybeSingle();
    const emailResult = await enviarEmail({
      to: body.cliente.email,
      idempotencyKey: `order-confirmation:${Number(pedido.id)}`,
      subject: `Pedido recibido #${pedido.id.slice(0, 8)} — La Manito Del Vegano`,
      html: plantillaConfirmacionPedido({
        ...pedido,
        id: String(pedido.id),
        trackingNumber: orderTracking?.tracking_number || null,
        cliente: { ...body.cliente, comuna: needsDeliveryDetails ? comuna : '' },
        fechaDespacho: needsDeliveryDetails ? fechaEntrega : 'Retiro en punto acordado',
        zonaEnvio: needsDeliveryDetails ? calculo.zonaNombre : 'Retiro en punto acordado',
        costoEnvio: calculo.costoEnvio,
      } as unknown as Pedido),
    });
    if (!emailResult.ok) console.error('No se pudo enviar email de confirmación:', emailResult.error);
  }

  return NextResponse.json({ pedidoId: pedido.id, total: totalConFidelidad, resumed: Boolean(resumed), carritoId });
}
