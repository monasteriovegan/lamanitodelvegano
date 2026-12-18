import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { getAgentRuntimeConfig } from '@/lib/ai/runtime-config';
import { sendMessage } from '@/lib/messaging/send';
import { persistMessage } from '@/lib/messaging/messages';
import { evaluateConversationOpportunity } from '@/lib/opportunities/service';
import { enviarEmail } from '@/lib/email/resend';
import { plantillaCarritoAbandonado } from '@/lib/email/templates';
import type { ItemCarrito } from '@/types/domain';
import { hasValidCronAuthorization } from '@/lib/security/cron-authorization';
import { scheduledJobEnabled } from '@/lib/runtime/production-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const HORAS_INACTIVIDAD = 2;
const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
const CLAIM_TIMEOUT_MS = 10 * 60 * 1000;

function recoveryText(nombre: string, items: ItemCarrito[], subtotal: number) {
  const firstName = nombre ? ` ${nombre.split(' ')[0]}` : '';
  const itemNames = items.slice(0, 2).map((item) => `${item.qty}× ${item.nombre}`).join(', ');
  const more = items.length > 2 ? ` +${items.length - 2} más` : '';
  return `Hola${firstName} 🌱 Dejaste ${itemNames || 'productos'}${more} en tu carrito ($${subtotal.toLocaleString('es-CL')}). Si quieres, te ayudo a terminar el pedido por aquí.`;
}

async function claimCart(db: ReturnType<typeof createSupabaseServiceClient>, cartId: string) {
  const token = crypto.randomUUID();
  const staleBefore = new Date(Date.now() - CLAIM_TIMEOUT_MS).toISOString();
  const { data, error } = await db
    .from('carritos_abandonados')
    .update({ recovery_claim_token: token, recovery_claimed_at: new Date().toISOString() })
    .eq('id', cartId)
    .eq('contactado', false)
    .eq('recuperado', false)
    .eq('recovery_delivery_status', 'idle')
    .or(`recovery_claimed_at.is.null,recovery_claimed_at.lt.${staleBefore}`)
    .select('id,recovery_claim_token,recovery_delivery_status')
    .maybeSingle();
  if (error) {
    console.error('abandoned_cart_claim_failed', { cartId, reason: error.message });
    return null;
  }
  return data?.recovery_claim_token === token && data.recovery_delivery_status === 'idle' ? token : null;
}

async function orderIsPaid(db: ReturnType<typeof createSupabaseServiceClient>, orderId: number | null) {
  if (!orderId) return false;
  const { data, error } = await db
    .from('pedidos')
    .select('payment_status,estado')
    .eq('id', orderId)
    .maybeSingle();
  if (error) {
    console.error('abandoned_cart_paid_check_failed', { orderId, reason: error.message });
    return true;
  }
  return String(data?.payment_status || '').toLowerCase() === 'paid' || String(data?.estado || '').toLowerCase() === 'pagado';
}

async function cartHasAvailableProducts(
  db: ReturnType<typeof createSupabaseServiceClient>,
  items: ItemCarrito[],
) {
  const productIds = Array.from(new Set(items.map((item) => String(item.productoId || '')).filter(Boolean)));
  const variantIds = Array.from(new Set(items.map((item) => String(item.variantId || '')).filter(Boolean)));
  if (!productIds.length || items.length === 0) return false;

  const [{ data: products, error: productsError }, { data: variants, error: variantsError }] = await Promise.all([
    db.from('productos').select('id,activo,maneja_stock,stock').in('id', productIds),
    variantIds.length
      ? db.from('product_variants').select('id,product_id,is_active,manages_stock,stock').in('id', variantIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (productsError || variantsError) {
    console.error('abandoned_cart_availability_check_failed', {
      reason: productsError?.message || variantsError?.message || 'unknown',
    });
    return false;
  }

  const productById = new Map((products || []).map((product: any) => [String(product.id), product]));
  const variantById = new Map((variants || []).map((variant: any) => [String(variant.id), variant]));
  const variantQuantities = new Map<string, number>();
  const productQuantities = new Map<string, number>();
  for (const item of items) {
    const qty = Math.max(1, Number(item.qty || 1));
    if (item.variantId) variantQuantities.set(String(item.variantId), (variantQuantities.get(String(item.variantId)) || 0) + qty);
    productQuantities.set(String(item.productoId), (productQuantities.get(String(item.productoId)) || 0) + qty);
  }

  return items.every((item) => {
    const product = productById.get(String(item.productoId));
    if (!product || product.activo !== true) return false;
    const variant = item.variantId ? variantById.get(String(item.variantId)) : null;
    if (item.variantId && (!variant || variant.product_id !== product.id || variant.is_active !== true)) return false;
    if (variant?.manages_stock === true && Number(variant.stock || 0) < Number(variantQuantities.get(String(item.variantId)) || 1)) return false;
    if (!variant && product.maneja_stock === true && Number(product.stock || 0) < Number(productQuantities.get(String(item.productoId)) || 1)) return false;
    return true;
  });
}

async function startDelivery(
  db: ReturnType<typeof createSupabaseServiceClient>,
  cartId: string,
  claimToken: string,
  channel: 'whatsapp' | 'email',
) {
  const { data, error } = await db
    .from('carritos_abandonados')
    .update({
      recovery_delivery_status: 'sending',
      recovery_delivery_key: `abandoned-cart:${cartId}:${channel}`,
      recovery_delivery_started_at: new Date().toISOString(),
      recovery_delivery_channel: channel,
      last_contact_error: null,
    })
    .eq('id', cartId)
    .eq('recovery_claim_token', claimToken)
    .eq('recovery_delivery_status', 'idle')
    .eq('contactado', false)
    .eq('recuperado', false)
    .select('id,recovery_delivery_status')
    .maybeSingle();
  if (error) {
    console.error('abandoned_cart_delivery_claim_failed', { cartId, channel, reason: error.message });
    return false;
  }
  return data?.recovery_delivery_status === 'sending';
}

async function releaseClaim(
  db: ReturnType<typeof createSupabaseServiceClient>,
  cartId: string,
  claimToken: string,
  patch: Record<string, unknown>,
) {
  await db
    .from('carritos_abandonados')
    .update({ recovery_claim_token: null, recovery_claimed_at: null, ...patch })
    .eq('id', cartId)
    .eq('recovery_claim_token', claimToken);
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  if (!hasValidCronAuthorization(authHeader, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  if (!scheduledJobEnabled('abandoned-carts')) {
    return NextResponse.json({ ok: false, paused: true }, { status: 503, headers: { 'Retry-After': '3600' } });
  }

  const db = createSupabaseServiceClient();
  const limite = new Date(Date.now() - HORAS_INACTIVIDAD * 60 * 60 * 1000).toISOString();
  const [{ data: globalConfig }, remyRuntime] = await Promise.all([
    db.from('integraciones_secretas').select('ai_enabled').eq('id', 'global').maybeSingle(),
    getAgentRuntimeConfig(db, 'remy'),
  ]);
  const cutoverToOpportunityEngine = remyRuntime.metadata?.opportunity_cart_cutover === true;

  const { data: carritos, error } = await db
    .from('carritos_abandonados')
    .select('id,business_unit_id,conversation_id,customer_id,order_id,source_channel,nombre,email,telefono,items,subtotal,contactado,recuperado,last_activity_at,recovery_attempts,recovery_delivery_status')
    .eq('contactado', false)
    .eq('recuperado', false)
    .lte('last_activity_at', limite)
    .gte('last_activity_at', new Date(Date.now() - SERVICE_WINDOW_MS).toISOString())
    .limit(50);

  if (error) {
    console.error('Error buscando carritos abandonados:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let enviados = 0;
  let fallidos = 0;
  let omitidos = 0;

  for (const carrito of carritos || []) {
    if (await orderIsPaid(db, carrito.order_id ? Number(carrito.order_id) : null)) {
      await db.from('carritos_abandonados').update({ recuperado: true, recovered_at: new Date().toISOString() }).eq('id', carrito.id).eq('order_id', carrito.order_id);
      omitidos += 1;
      continue;
    }
    const items = Array.isArray(carrito.items) ? carrito.items as ItemCarrito[] : [];
    if (!(await cartHasAvailableProducts(db, items))) {
      omitidos += 1;
      continue;
    }
    const nombre = String(carrito.nombre || '');
    const subtotal = Number(carrito.subtotal || 0);
    let sent = false;
    let deliveryUncertain = false;

    if (carrito.conversation_id) {
      try {
        await evaluateConversationOpportunity(db, carrito.conversation_id);
      } catch (opportunityError) {
        console.error('cart_opportunity_evaluation_failed', {
          cartId: carrito.id,
          reason: opportunityError instanceof Error ? opportunityError.message : 'unknown',
        });
      }
    }

    // During observation the legacy sender stays active. Once the explicit
    // persisted cutover switch is enabled, this cron stops sending so only the
    // new opportunity runner owns the cart-abandoned stage.
    if (cutoverToOpportunityEngine) {
      omitidos += 1;
      continue;
    }

    const claimToken = await claimCart(db, String(carrito.id));
    if (!claimToken) {
      omitidos += 1;
      continue;
    }

    if (await orderIsPaid(db, carrito.order_id ? Number(carrito.order_id) : null)) {
      await releaseClaim(db, String(carrito.id), claimToken, { recuperado: true, recovered_at: new Date().toISOString() });
      omitidos += 1;
      continue;
    }

    if (globalConfig?.ai_enabled && carrito.telefono && carrito.conversation_id && carrito.source_channel === 'whatsapp') {
      const { data: conversation } = await db.from('conversations')
        .select('id,ai_enabled,human_takeover,labels,metadata,external_conversation_id')
        .eq('id', carrito.conversation_id)
        .maybeSingle();
      const personal = Boolean(conversation?.metadata?.personal || conversation?.labels?.includes?.('personal'));

      if (conversation?.ai_enabled && !conversation.human_takeover && !personal) {
        const { data: lastInbound } = await db.from('omnichannel_messages')
          .select('sent_at,created_at')
          .eq('conversation_id', carrito.conversation_id)
          .eq('direction', 'inbound')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        const inboundAt = lastInbound?.sent_at || lastInbound?.created_at || null;
        const windowOpen = Boolean(inboundAt && Date.now() - new Date(inboundAt).getTime() < SERVICE_WINDOW_MS);

        if (windowOpen) {
          const deliveryStarted = await startDelivery(db, String(carrito.id), claimToken, 'whatsapp');
          if (!deliveryStarted) {
            omitidos += 1;
            continue;
          }
          if (await orderIsPaid(db, carrito.order_id ? Number(carrito.order_id) : null)) {
            await releaseClaim(db, String(carrito.id), claimToken, { recovery_delivery_status: 'idle', recuperado: true, recovered_at: new Date().toISOString() });
            omitidos += 1;
            continue;
          }
          try {
            const text = recoveryText(nombre, items, subtotal);
            const result = await sendMessage({
              channel: 'whatsapp',
              conversationId: carrito.conversation_id,
              customerId: carrito.customer_id || undefined,
              to: String(conversation.external_conversation_id || carrito.telefono),
              text,
              mode: 'automatic',
              automationAuthorized: true,
              agent: 'remy',
            });
            sent = true;
            try {
              await persistMessage(db, {
                channel: 'whatsapp', provider: 'meta', transport: 'cloud_api', provider_message_id: result.providerMessageId,
                external_thread_id: String(conversation.external_conversation_id || carrito.telefono),
                external_user_id: String(conversation.external_conversation_id || carrito.telefono),
                direction: 'outbound', sender_type: 'remy', text, message_type: 'text', sent_at: new Date().toISOString(),
                raw_payload: { source: 'remy_cart_recovery', deterministic: true, provider_response: result.raw },
              });
            } catch (persistError) {
              console.error('remy_cart_recovery_persist_failed_after_send', { cartId: carrito.id, reason: persistError instanceof Error ? persistError.message : 'unknown' });
            }
            await db.from('carritos_abandonados').update({ recovery_delivery_status: 'sent', recovery_delivery_message_id: result.providerMessageId || null }).eq('id', carrito.id).eq('recovery_claim_token', claimToken);
          } catch (sendError) {
            console.error('remy_cart_recovery_whatsapp_failed', {
              cartId: carrito.id,
              reason: sendError instanceof Error ? sendError.message : 'unknown',
            });
            // The provider may have accepted the message before a downstream
            // usage/transport operation failed. Keep the delivery claim in an
            // uncertain state so a later cron run cannot send a duplicate.
            deliveryUncertain = true;
            await db.from('carritos_abandonados').update({
              recovery_delivery_status: 'sending',
              last_contact_error: 'send_uncertain',
            }).eq('id', carrito.id).eq('recovery_claim_token', claimToken);
          }
        }
      }
    }

    if (!sent && carrito.email) {
      const deliveryStarted = await startDelivery(db, String(carrito.id), claimToken, 'email');
      if (deliveryStarted && !(await orderIsPaid(db, carrito.order_id ? Number(carrito.order_id) : null))) try {
        const result = await enviarEmail({
          to: carrito.email,
          subject: 'Dejaste algo en tu carrito 🌿',
          html: plantillaCarritoAbandonado(nombre, items, subtotal),
          idempotencyKey: `abandoned-cart:${String(carrito.id)}:email`,
        });
        if (result.ok) {
          sent = true;
          await db.from('carritos_abandonados').update({
            recovery_delivery_status: 'sent',
            recovery_delivery_message_id: result.providerId || null,
          }).eq('id', carrito.id).eq('recovery_claim_token', claimToken);
        } else if (result.delivery === 'unknown') {
          deliveryUncertain = true;
          await db.from('carritos_abandonados').update({
            recovery_delivery_status: 'sending',
            last_contact_error: 'send_uncertain',
          }).eq('id', carrito.id).eq('recovery_claim_token', claimToken);
        }
      } catch (sendError) {
        console.error('abandoned_cart_email_failed', {
          cartId: carrito.id,
          reason: sendError instanceof Error ? sendError.message : 'unknown',
        });
      }
    }

    if (sent) {
      enviados += 1;
      await db.from('carritos_abandonados').update({
        contactado: true,
        contacted_at: new Date().toISOString(),
        last_contact_channel: carrito.telefono && carrito.conversation_id ? 'whatsapp' : 'email',
        last_contact_error: null,
        recovery_claim_token: null,
        recovery_claimed_at: null,
        recovery_attempts: Number(carrito.recovery_attempts || 0) + 1,
        recovery_delivery_status: sent ? 'sent' : 'idle',
      }).eq('id', carrito.id).eq('recovery_claim_token', claimToken).eq('recuperado', false);
    } else {
      const hasRecoveryChannel = Boolean(carrito.email || (carrito.telefono && carrito.conversation_id));
      hasRecoveryChannel ? (fallidos += 1) : (omitidos += 1);
      await releaseClaim(db, String(carrito.id), claimToken, {
        recovery_attempts: Number(carrito.recovery_attempts || 0) + 1,
        last_contact_error: deliveryUncertain ? 'send_uncertain' : (hasRecoveryChannel ? 'no_message_sent' : 'no_recovery_channel'),
        recovery_delivery_status: deliveryUncertain ? 'sending' : 'idle',
      });
    }
  }

  return NextResponse.json({
    ok: true,
    revisados: carritos?.length || 0,
    enviados,
    fallidos,
    omitidos,
    opportunity_cart_cutover: cutoverToOpportunityEngine,
  });
}
