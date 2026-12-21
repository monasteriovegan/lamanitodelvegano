'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { requireRole } from '@/lib/supabase/require-role';
import type { EstadoPedido } from '@/types/domain';
import { OrderRepository, normalizeOrderStatus, type AdminOrder } from '@/lib/repositories/orders-repository';
import { CustomerRepository } from '@/lib/repositories/customers-repository';
import { syncPaidWebPurchaseToMeta } from '@/lib/meta/conversions-api';
import { notifyOrderTransitions } from '@/lib/orders/order-notifications';
import {
  createManualOrder,
  updateFullOrder,
  type FullOrderUpdateInput,
  type ManualOrderInput,
} from '@/lib/orders/admin-order-admin';

const BUSINESS_UNIT_ID = 'f3b57ce7-0796-40e5-94f1-07cb2b48ba85';
const PAYMENT_STATUSES = new Set(['pending', 'paid', 'failed', 'refunded', 'partial']);
const PAYMENT_METHODS = new Set(['transfer', 'mercadopago', 'flow', 'cash', 'card', 'other']);
const CHANNELS = new Set(['web', 'whatsapp', 'instagram', 'messenger', 'manual', 'admin']);
const LEGACY_STATUSES = new Set(['Pendiente', 'Pagado', 'Despachado', 'Completado', 'Cancelado']);

async function notifyOrderChange(db: ReturnType<typeof createSupabaseServiceClient>, before: AdminOrder, after: AdminOrder) {
  try {
    await notifyOrderTransitions(db, before, after);
  } catch (error) {
    console.error('order_transition_notification_failed', {
      orderId: after.numeric_id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
  }
}

type RawItem = {
  custom?: boolean;
  productoId?: string | null;
  nombre?: string;
  qty?: number | string;
  precio?: number | string;
  formato?: string | null;
  variedad?: string | null;
  notas?: string | null;
};

type AdminOrderPayload = {
  draftKey?: string;
  conversationId?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  address?: string | null;
  comuna?: string | null;
  deliveryDate?: string | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  shippingCost?: number | string | null;
  shippingZoneId?: string | null;
  shippingZoneName?: string | null;
  sourceChannel?: string | null;
  estado?: string | null;
  adminNotes?: string | null;
  notes?: string | null;
  updateCrm?: boolean;
  items?: RawItem[];
};

function cleanText(value: unknown) {
  const text = String(value ?? '').trim();
  return text || null;
}

function normalizeOrderItems(raw: unknown) {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('El pedido debe tener al menos un producto.');
  const items = raw.map((input, index) => {
    const row = (input || {}) as RawItem;
    const qty = Math.trunc(Number(row.qty));
    const precio = Math.round(Number(row.precio));
    const nombre = cleanText(row.nombre);
    const productoId = cleanText(row.productoId);
    const custom = Boolean(row.custom || !productoId);
    if (!Number.isInteger(qty) || qty <= 0) throw new Error(`Cantidad inválida en el ítem ${index + 1}.`);
    if (!Number.isFinite(precio) || precio < 0) throw new Error(`Precio inválido en el ítem ${index + 1}.`);
    if (!nombre) throw new Error(`Falta el nombre del ítem ${index + 1}.`);
    if (!custom && !productoId) throw new Error(`Falta el producto de catálogo en el ítem ${index + 1}.`);
    return {
      ...(custom ? { custom: true } : { productoId }),
      nombre,
      qty,
      precio,
      ...(cleanText(row.formato) ? { formato: cleanText(row.formato) } : {}),
      ...(cleanText(row.variedad) ? { variedad: cleanText(row.variedad) } : {}),
      ...(cleanText(row.notas) ? { notas: cleanText(row.notas) } : {}),
    };
  });
  const stockItems = items.filter((item) => 'productoId' in item && Boolean(item.productoId));
  const subtotal = items.reduce((sum, item) => sum + item.qty * item.precio, 0);
  return { items, stockItems, subtotal };
}

function parseShipping(value: unknown) {
  const number = Math.round(Number(value || 0));
  if (!Number.isFinite(number) || number < 0) throw new Error('Costo de envío inválido.');
  return number;
}

export async function cambiarEstadoPedido(id: string, nuevoEstado: EstadoPedido) {
  await requireRole(['admin', 'soporte', 'bodega']);
  const supabase = createSupabaseServiceClient();
  const repository = new OrderRepository(supabase);
  const before = await repository.getById(id);
  if (!before) throw new Error('Pedido no encontrado.');
  const pedido = await repository.update(id, { status: normalizeOrderStatus(nuevoEstado) });
  await notifyOrderChange(supabase, before, pedido);
  revalidatePath('/admin/pedidos');
  revalidatePath('/admin');
}

export async function guardarPedidoGestion(id: string, nuevoEstado: EstadoPedido, trackingNumber: string, adminNotes: string) {
  await requireRole(['admin', 'soporte', 'bodega']);
  const supabase = createSupabaseServiceClient();
  const repository = new OrderRepository(supabase);
  const before = await repository.getById(id);
  if (!before) throw new Error('Pedido no encontrado.');
  const pedido = await repository.update(id, {
    status: normalizeOrderStatus(nuevoEstado),
    tracking_number: trackingNumber,
    admin_notes: adminNotes,
  });
  await notifyOrderChange(supabase, before, pedido);
  revalidatePath(`/admin/pedidos/${id}`);
  revalidatePath('/admin/pedidos');
  revalidatePath('/admin');
}

export async function confirmarPagoPedido(id: string, paymentMethod: string) {
  const admin = await requireRole(['admin', 'soporte']);
  paymentMethod = String(paymentMethod || '').trim().toLowerCase();
  if (!PAYMENT_METHODS.has(paymentMethod)) throw new Error('Medio de pago inválido.');

  const db = createSupabaseServiceClient();
  const repository = new OrderRepository(db);
  const current = await repository.getById(id);
  if (!current) throw new Error('Pedido no encontrado.');
  if (current.payment_status === 'refunded') throw new Error('Un pedido reembolsado no puede confirmarse como pagado.');

  if (current.payment_status === 'paid') {
    if (current.payment_method !== paymentMethod) {
      await repository.update(id, { payment_method: paymentMethod }, admin.email || admin.id || undefined);
    }
    await syncPaidWebPurchaseToMeta(db, id, 'admin_confirm_payment_existing');
    revalidatePath(`/admin/pedidos/${id}`);
    revalidatePath('/admin/pedidos');
    revalidatePath('/admin');
    return { ok: true, alreadyPaid: true, paymentMethod };
  }

  const updated = await repository.update(id, {
    status: 'confirmed',
    payment_status: 'paid',
    payment_method: paymentMethod,
  }, admin.email || admin.id || undefined);
  await notifyOrderChange(db, current, updated);
  await syncPaidWebPurchaseToMeta(db, id, 'admin_confirm_payment');
  revalidatePath(`/admin/pedidos/${id}`);
  revalidatePath('/admin/pedidos');
  revalidatePath('/admin');
  return { ok: true, alreadyPaid: false, paymentMethod };
}

export async function guardarPedidoCompleto(id: string, payload: AdminOrderPayload) {
  const admin = await requireRole(['admin', 'soporte']);
  const { items, stockItems } = normalizeOrderItems(payload.items);
  const paymentStatus = String(payload.paymentStatus || 'pending');
  const sourceChannel = String(payload.sourceChannel || 'manual');
  const estado = String(payload.estado || 'Pendiente');
  if (!PAYMENT_STATUSES.has(paymentStatus)) throw new Error('Estado de pago inválido.');
  if (!CHANNELS.has(sourceChannel)) throw new Error('Canal inválido.');
  if (!LEGACY_STATUSES.has(estado)) throw new Error('Estado operacional inválido.');

  const input: FullOrderUpdateInput = {
    customerName: cleanText(payload.customerName), customerPhone: cleanText(payload.customerPhone), customerEmail: cleanText(payload.customerEmail),
    address: cleanText(payload.address), comuna: cleanText(payload.comuna), deliveryDate: cleanText(payload.deliveryDate),
    paymentMethod: cleanText(payload.paymentMethod), paymentStatus: paymentStatus as FullOrderUpdateInput['paymentStatus'],
    shippingCost: parseShipping(payload.shippingCost), shippingZoneId: cleanText(payload.shippingZoneId), shippingZoneName: cleanText(payload.shippingZoneName),
    sourceChannel: sourceChannel as FullOrderUpdateInput['sourceChannel'], estado: estado as FullOrderUpdateInput['estado'],
    adminNotes: cleanText(payload.adminNotes), notes: cleanText(payload.notes), items, stockItems,
  };

  const db = createSupabaseServiceClient();
  const repository = new OrderRepository(db);
  const before = await repository.getById(id);
  if (!before) throw new Error('Pedido no encontrado.');
  const order = await updateFullOrder(db, id, input, admin.email || admin.id || null);
  await notifyOrderChange(db, before, order);
  if (paymentStatus === 'paid') {
    await syncPaidWebPurchaseToMeta(db, id, 'admin_full_order_save');
  }
  let crmSync: boolean | null = null;
  if (payload.updateCrm === true) {
    crmSync = false;
    try {
      const { data: rawOrder, error: rawOrderError } = await db.from('pedidos').select('business_unit_id,customer_id').eq('id', Number(id)).maybeSingle();
      if (rawOrderError) throw rawOrderError;
      if (!rawOrder?.business_unit_id || !rawOrder?.customer_id) throw new Error('order_customer_not_linked');
      const customers = new CustomerRepository(db);
      const current = await customers.getById(String(rawOrder.customer_id));
      if (!current) throw new Error('crm_customer_not_found');
      const phone = cleanText(payload.customerPhone) || current.phone;
      const nombre = cleanText(payload.customerName) || current.nombre;
      if (!phone || !nombre) throw new Error('crm_identity_incomplete');
      await customers.upsertCheckoutContact(String(rawOrder.business_unit_id), {
        email: cleanText(payload.customerEmail) ?? current.email,
        phone,
        nombre,
        direccion: cleanText(payload.address) ?? current.direccion,
        comuna: cleanText(payload.comuna) ?? cleanText(current.metadata?.comuna),
      }, String(rawOrder.customer_id));
      crmSync = true;
    } catch (crmError) {
      console.error('admin_order_crm_sync_failed', { orderId: id, reason: crmError instanceof Error ? crmError.message : 'unknown' });
    }
  }
  revalidatePath(`/admin/pedidos/${id}`);
  revalidatePath('/admin/pedidos');
  revalidatePath('/admin');
  return { ok: true, orderId: order.numeric_id, crmSync };
}

export async function crearPedidoManual(payload: AdminOrderPayload) {
  const admin = await requireRole(['admin', 'soporte']);
  const { items, stockItems, subtotal } = normalizeOrderItems(payload.items);
  const paymentStatus = String(payload.paymentStatus || 'pending');
  const sourceChannel = String(payload.sourceChannel || 'manual');
  if (!PAYMENT_STATUSES.has(paymentStatus)) throw new Error('Estado de pago inválido.');
  if (!CHANNELS.has(sourceChannel)) throw new Error('Canal inválido.');
  const customerName = cleanText(payload.customerName);
  if (!customerName) throw new Error('El nombre del cliente es obligatorio.');
  const shippingCost = parseShipping(payload.shippingCost);
  const draftKey = cleanText(payload.draftKey) || randomUUID();
  const db = createSupabaseServiceClient();

  const conversationId = cleanText(payload.conversationId);
  if (conversationId) {
    const { data: conversation, error: conversationError } = await db
      .from('conversations')
      .select('id,business_unit_id,customer_id,contact_id,order_id,channel,labels')
      .eq('id', conversationId)
      .maybeSingle();
    if (conversationError) throw conversationError;
    if (!conversation) throw new Error('conversation_not_found');
    if (conversation.order_id) throw new Error(`conversation_already_has_order:${conversation.order_id}`);
    const trustedCustomerId = String(conversation.customer_id || conversation.contact_id || '');
    if (!trustedCustomerId) throw new Error('conversation_customer_not_found');
    const trustedChannel = String(conversation.channel || '');
    if (!['whatsapp', 'instagram'].includes(trustedChannel)) throw new Error('conversation_channel_not_supported');

    const order = await new OrderRepository(db).createConversationOrder({
      idempotencyKey: `admin-conversation:${conversationId}:${draftKey}`,
      businessUnitId: String(conversation.business_unit_id || BUSINESS_UNIT_ID),
      customerId: trustedCustomerId,
      conversationId,
      customerEmail: cleanText(payload.customerEmail),
      customerName,
      customerPhone: cleanText(payload.customerPhone),
      address: cleanText(payload.address),
      comuna: cleanText(payload.comuna),
      items,
      stockItems,
      total: subtotal + shippingCost,
      paymentMethod: cleanText(payload.paymentMethod) || 'transfer',
      paymentConfirmed: paymentStatus === 'paid',
      shippingCost,
      shippingZoneId: cleanText(payload.shippingZoneId),
      shippingZoneName: cleanText(payload.shippingZoneName),
      deliveryDate: cleanText(payload.deliveryDate),
      sourceChannel: trustedChannel,
      adminNotes: cleanText(payload.adminNotes),
      attribution: { utm_source: trustedChannel, utm_medium: 'admin_conversation_manual' },
    });

    const labels = Array.from(new Set([...(Array.isArray(conversation.labels) ? conversation.labels.map(String) : []), 'pedido', ...(paymentStatus === 'paid' ? ['pagado'] : [])]));
    const { error: linkError } = await db.from('conversations').update({
      order_id: order.numeric_id,
      customer_id: trustedCustomerId,
      labels,
      updated_at: new Date().toISOString(),
    }).eq('id', conversationId).is('order_id', null);
    if (linkError) throw linkError;
    await db.from('omnichannel_messages').update({ order_id: order.numeric_id }).eq('conversation_id', conversationId).is('order_id', null);

    revalidatePath('/admin/conversaciones');
    revalidatePath('/admin/pedidos');
    revalidatePath('/admin');
    return { ok: true, orderId: order.numeric_id };
  }

  const input: ManualOrderInput = {
    idempotencyKey: `admin:${admin.id}:${draftKey}`,
    businessUnitId: BUSINESS_UNIT_ID,
    customerId: cleanText(payload.customerId),
    customerEmail: cleanText(payload.customerEmail),
    customerName,
    customerPhone: cleanText(payload.customerPhone),
    address: cleanText(payload.address),
    comuna: cleanText(payload.comuna),
    items,
    stockItems,
    total: subtotal + shippingCost,
    paymentMethod: cleanText(payload.paymentMethod) || 'transfer',
    paymentStatus: paymentStatus as ManualOrderInput['paymentStatus'],
    shippingCost,
    shippingZoneId: cleanText(payload.shippingZoneId),
    shippingZoneName: cleanText(payload.shippingZoneName),
    deliveryDate: cleanText(payload.deliveryDate),
    sourceChannel: sourceChannel as ManualOrderInput['sourceChannel'],
    adminNotes: cleanText(payload.adminNotes),
    attribution: { utm_source: sourceChannel, utm_medium: 'admin_manual' },
  };
  const order = await createManualOrder(db, input);
  revalidatePath('/admin/pedidos');
  revalidatePath('/admin');
  return { ok: true, orderId: order.numeric_id };
}

export async function guardarViaPagoPedido(id: number, channel: string | null) {
  const admin = await requireRole(['admin', 'soporte']);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Pedido inválido.');
  const allowed = new Set(['payment_link','web_checkout','bank_transfer','cash','other']);
  if (channel !== null && !allowed.has(channel)) throw new Error('Vía de pago inválida.');
  const db = createSupabaseServiceClient();
  const { error } = await db.rpc('admin_set_payment_channel_v1', {
    p_id: id, p_channel: channel, p_actor: admin.email || admin.id || 'admin',
  });
  if (error) throw new Error('No se pudo guardar la vía de pago.');
  revalidatePath('/admin/pedidos');
  revalidatePath('/admin/pedidos/' + id);
}
