import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdminOrder } from '@/lib/repositories/orders-repository';
import { sendMessage } from '@/lib/messaging/send';
import { persistMessage } from '@/lib/messaging/messages';
import { enviarEmail } from '@/lib/email/resend';
import { OFFICIAL_SITE_URL } from '@/lib/site-url';

const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

type OrderNotificationEvent = 'payment_paid' | 'status_changed';
export type OrderNotificationResult = {
  event: OrderNotificationEvent;
  channel: 'whatsapp' | 'email' | 'none';
  sent: boolean;
  reason?: string;
};

function clp(value: number) {
  return `$${Number(value || 0).toLocaleString('es-CL')}`;
}

function firstName(order: AdminOrder) {
  return String(order.customer_name || '').trim().split(/\s+/)[0] || '';
}

function trackingUrl(order: AdminOrder) {
  return order.tracking_number
    ? `${OFFICIAL_SITE_URL}/seguimiento?id=${encodeURIComponent(order.tracking_number)}`
    : `${OFFICIAL_SITE_URL}/pedido/${order.numeric_id}`;
}

function statusCopy(status: AdminOrder['status']) {
  switch (status) {
    case 'confirmed': return { label: 'confirmado', title: 'Tu pedido está confirmado ✅', message: 'Tu pedido quedó confirmado.' };
    case 'processing': return { label: 'en preparación', title: 'Estamos preparando tu pedido 🌱', message: 'Tu pedido está en preparación.' };
    case 'shipped': return { label: 'en camino', title: 'Tu pedido va en camino 🚚', message: 'Tu pedido ya salió a despacho.' };
    case 'delivered': return { label: 'entregado', title: 'Tu pedido fue entregado 📦', message: 'Tu pedido fue marcado como entregado.' };
    case 'cancelled': return { label: 'cancelado', title: 'Actualización de tu pedido', message: 'El estado de tu pedido cambió a cancelado. Si necesitas ayuda, contáctanos.' };
    default: return { label: 'pendiente', title: 'Actualización de tu pedido', message: 'El estado de tu pedido cambió a pendiente.' };
  }
}

function notificationText(order: AdminOrder, event: OrderNotificationEvent) {
  const name = firstName(order);
  const hello = name ? `Hola ${name}. ` : '';
  const tracker = order.tracking_number
    ? ` Código de seguimiento: ${order.tracking_number}. Rastréalo aquí: ${trackingUrl(order)}`
    : ` Puedes revisar el estado aquí: ${trackingUrl(order)}`;
  if (event === 'payment_paid') {
    return `${hello}¡Gracias por tu compra! Recibimos y confirmamos el pago de tu pedido #${order.numeric_id} por ${clp(order.total)}.${tracker} Te avisaremos cuando cambie su estado.`;
  }
  const copy = statusCopy(order.status);
  return `${hello}${copy.message} Pedido #${order.numeric_id}.${tracker}`;
}

function escapeHtml(value: unknown) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function notificationEmail(order: AdminOrder, event: OrderNotificationEvent) {
  const name = escapeHtml(firstName(order));
  const orderId = escapeHtml(order.numeric_id);
  const safeTracking = escapeHtml(order.tracking_number || '');
  const safeTrackingUrl = escapeHtml(trackingUrl(order));
  const tracking = `<div style="margin:20px 0;padding:16px;background:#f3faf6;border:1px solid #d8eee2;border-radius:12px;">
      ${order.tracking_number ? `<p style="font-size:13px;color:#444;margin:0 0 8px;"><strong>Código de seguimiento:</strong> ${safeTracking}</p>` : ''}
      <a href="${safeTrackingUrl}" style="display:inline-block;background:#059669;color:white;text-decoration:none;padding:11px 18px;border-radius:999px;font-size:14px;font-weight:600;">Rastrear mi pedido</a>
    </div>`;
  const content = event === 'payment_paid'
    ? `<h1 style="font-size:22px;margin:0 0 10px;">¡Pago confirmado! ✅</h1>
       <p style="font-size:15px;color:#444;line-height:1.55;">${name ? `Hola ${name}. ` : ''}Gracias por tu compra. Recibimos y confirmamos el pago de tu pedido <strong>#${orderId}</strong> por <strong>${escapeHtml(clp(order.total))}</strong>. Te avisaremos cada vez que cambie su estado.</p>
       ${tracking}`
    : `<h1 style="font-size:22px;margin:0 0 10px;">${escapeHtml(statusCopy(order.status).title)}</h1>
       <p style="font-size:15px;color:#444;line-height:1.55;">${name ? `Hola ${name}. ` : ''}${escapeHtml(statusCopy(order.status).message)} Pedido <strong>#${orderId}</strong>.</p>
       ${tracking}`;

  return `<div style="background:#f5f7f5;padding:24px 0;"><div style="font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1a1a1a;max-width:480px;margin:0 auto;padding:32px 24px;background:#fff;border-radius:16px;border:1px solid #e5e5e5;"><p style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#059669;font-weight:700;margin:0 0 16px;">La Manito Del Vegano</p>${content}<p style="margin-top:32px;padding-top:16px;border-top:1px solid #eee;font-size:12px;color:#888;">100% plant-based · Santiago y Pucón</p></div></div>`;
}

export function orderNotificationEvents(before: AdminOrder, after: AdminOrder): OrderNotificationEvent[] {
  const events: OrderNotificationEvent[] = [];
  const paymentBecamePaid = before.payment_status !== 'paid' && after.payment_status === 'paid';
  if (paymentBecamePaid) events.push('payment_paid');
  if (before.status !== after.status && !(paymentBecamePaid && after.status === 'confirmed')) events.push('status_changed');
  return events;
}

async function latestWhatsappConversation(db: SupabaseClient, order: AdminOrder) {
  if (!order.customer_id) return null;
  const { data, error } = await db.from('conversations')
    .select('id,external_conversation_id,last_message_at')
    .eq('customer_id', order.customer_id)
    .eq('channel', 'whatsapp')
    .order('last_message_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function whatsappWindowOpen(db: SupabaseClient, conversationId: string) {
  const { data, error } = await db.from('omnichannel_messages')
    .select('sent_at,created_at')
    .eq('conversation_id', conversationId)
    .eq('direction', 'inbound')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  const inboundAt = data?.sent_at || data?.created_at || null;
  if (!inboundAt) return false;
  const elapsed = Date.now() - new Date(inboundAt).getTime();
  return Number.isFinite(elapsed) && elapsed >= 0 && elapsed < SERVICE_WINDOW_MS;
}

async function sendOne(db: SupabaseClient, order: AdminOrder, event: OrderNotificationEvent): Promise<OrderNotificationResult> {
  const text = notificationText(order, event);

  try {
    const conversation = await latestWhatsappConversation(db, order);
    if (conversation?.id && await whatsappWindowOpen(db, String(conversation.id))) {
      const to = String(conversation.external_conversation_id || order.customer_phone || '').trim();
      if (to) {
        try {
          const result = await sendMessage({
            channel: 'whatsapp',
            conversationId: String(conversation.id),
            customerId: order.customer_id || undefined,
            to,
            text,
            mode: 'automatic',
            automationAuthorized: true,
            agent: 'system',
          });
          await persistMessage(db, {
            channel: 'whatsapp',
            provider: 'meta',
            transport: 'cloud_api',
            provider_message_id: result.providerMessageId,
            external_thread_id: to,
            external_user_id: to,
            direction: 'outbound',
            sender_type: 'system',
            text,
            message_type: 'text',
            sent_at: new Date().toISOString(),
            raw_payload: {
              source: 'order_status_notification',
              deterministic: true,
              event,
              order_id: order.numeric_id,
              provider_response: result.raw,
            },
          });
          return { event, channel: 'whatsapp', sent: true };
        } catch (error) {
          console.error('order_notification_whatsapp_failed', {
            orderId: order.numeric_id,
            event,
            reason: error instanceof Error ? error.message : 'unknown',
          });
        }
      }
    }
  } catch (error) {
    console.error('order_notification_window_check_failed', {
      orderId: order.numeric_id,
      event,
      reason: error instanceof Error ? error.message : 'unknown',
    });
  }

  const email = String(order.customer_email || '').trim();
  if (email) {
    const result = await enviarEmail({
      to: email,
      idempotencyKey: `order-transition:${order.numeric_id}:${event}`,
      subject: event === 'payment_paid'
        ? `¡Gracias por tu compra! Pago confirmado · Pedido #${order.numeric_id}`
        : `${statusCopy(order.status).title} · Pedido #${order.numeric_id}`,
      html: notificationEmail(order, event),
    });
    if (result.ok) return { event, channel: 'email', sent: true };
    return { event, channel: 'email', sent: false, reason: result.error };
  }

  return { event, channel: 'none', sent: false, reason: 'no_available_channel' };
}

export async function notifyOrderTransitions(
  db: SupabaseClient,
  before: AdminOrder,
  after: AdminOrder,
): Promise<OrderNotificationResult[]> {
  const events = orderNotificationEvents(before, after);
  const results: OrderNotificationResult[] = [];
  for (const event of events) results.push(await sendOne(db, after, event));
  return results;
}
