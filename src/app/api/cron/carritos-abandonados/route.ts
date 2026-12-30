import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { enviarEmail } from '@/lib/email/resend';
import { plantillaCarritoAbandonado } from '@/lib/email/templates';
import { cartReminderStage, recoverySignature } from '@/lib/cart/recovery';
import type { ItemCarrito } from '@/types/domain';
import { hasValidCronAuthorization } from '@/lib/security/cron-authorization';
import { scheduledJobEnabled } from '@/lib/runtime/production-controls';
import { getAgentRuntimeConfig } from '@/lib/ai/runtime-config';
import { evaluateConversationOpportunity } from '@/lib/opportunities/service';
import { activeDeliveryDates } from '@/lib/pricing/fechas';
import { christmasDeliveryDates } from '@/lib/catalog/christmas-specials';
import { CatalogRepository } from '@/lib/catalog/catalog-repository';
import { externalSideEffectsBlocked } from '@/lib/runtime/preview-safety';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export async function GET(req: NextRequest) {
  if (!hasValidCronAuthorization(req.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  if (!scheduledJobEnabled('abandoned-carts')) {
    return NextResponse.json({ ok: false, paused: true }, { status: 503, headers: { 'Retry-After': '3600' } });
  }

  const dryRun = req.nextUrl.searchParams.get('dryRun') === 'true';
  if (!dryRun && externalSideEffectsBlocked()) return NextResponse.json({ ok: false, paused: true }, { status: 503 });
  if (!activeDeliveryDates().length) return NextResponse.json({ ok: true, reviewed: 0, sent: 0, reason: 'delivery_window_closed' });
  const db = createSupabaseServiceClient();
  const now = Date.now();
  const { data: carts, error } = await db.from('carritos_abandonados')
    .select('id,business_unit_id,nombre,email,items,subtotal,created_at,last_activity_at,recuperado,contactado,recovery_attempts,recovery_delivery_status,conversation_id,order_id')
    .eq('recuperado', false)
    .in('recovery_delivery_status', ['idle', 'failed', 'sent', 'sending'])
    .gte('created_at', new Date(now - MAX_AGE_MS).toISOString())
    .lte('last_activity_at', new Date(now - 30 * 60 * 1000).toISOString())
    .order('last_activity_at', { ascending: false })
    .limit(100);

  if (error) {
    console.error('cart_recovery_query_failed', { reason: error.message });
    return NextResponse.json({ error: 'No se pudieron revisar los carritos.' }, { status: 500 });
  }

  const runtime = await getAgentRuntimeConfig(db, 'remy');
  const cutoverToOpportunityEngine = runtime.metadata?.opportunity_cart_cutover === true;
  for (const cart of carts || []) {
    if (dryRun || !cart.conversation_id) continue;
    try {
      await evaluateConversationOpportunity(db, cart.conversation_id);
    } catch (opportunityError) {
      console.error('cart_opportunity_evaluation_failed', { cartId: cart.id, reason: opportunityError instanceof Error ? opportunityError.message : 'unknown' });
    }
  }
  // During observation the legacy sender remains available. Once the explicit
  // cutover is enabled, the opportunity runner owns those conversations.
  if (cutoverToOpportunityEngine) {
    return NextResponse.json({ ok: true, reviewed: carts?.length || 0, sent: 0, failed: 0, skipped: carts?.length || 0, opportunity_cart_cutover: true });
  }

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let eligible = 0;
  const seen = new Set<string>();
  for (const cart of carts || []) {
    const attempts = Number(cart.recovery_attempts || 0);
    const inactivityMs = now - new Date(cart.last_activity_at || cart.created_at).getTime();
    const stage = cartReminderStage(attempts, inactivityMs);
    if (!stage || stage > 2 || (attempts === 0 && cart.contactado) || !cart.email || !Array.isArray(cart.items) || cart.items.length === 0) {
      skipped++;
      continue;
    }

    const contactKey = `${cart.business_unit_id}:${String(cart.email).trim().toLowerCase()}`;
    if (!cart.business_unit_id || seen.has(contactKey) || /diagnóstico|diagnostico|prueba/i.test(String(cart.nombre || ''))) { skipped++; continue; }
    seen.add(contactKey);
    // Never send a recovery link for a customer paid since this cart, an
    // expired/unavailable product, or a calendar with no permitted delivery.
    const { data: paid, error: paidError } = await db.from('pedidos').select('id')
      .eq('business_unit_id', cart.business_unit_id).ilike('customer_email', String(cart.email).trim())
      .eq('payment_status', 'paid').gte('created_at', cart.created_at).limit(1);
    if (paidError || paid?.length) { skipped++; continue; }
    const lines = cart.items as Array<{ productoId?: string; variantId?: string; qty?: number }>;
    const ids = [...new Set(lines.map((line) => String(line.productoId || '')).filter(Boolean))];
    if (!ids.length || ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) { skipped++; continue; }
    try {
      const products = await new CatalogRepository(db).listActive(cart.business_unit_id);
      const relevant = new Map(products.filter(p => ids.includes(p.id)).map(p => [p.id, p]));
      const possibleDates = christmasDeliveryDates(activeDeliveryDates(), ids);
      const { data: blocked, error: blockError } = await db.from('blocked_delivery_dates').select('date').eq('business_unit_id', cart.business_unit_id).in('date', possibleDates);
      const dates = possibleDates.filter(date => !(blocked || []).some(row => row.date === date));
      const valid = !blockError && dates.length > 0 && lines.every(line => {
        const product = relevant.get(String(line.productoId));
        if (!product || !product.active || !Number.isInteger(line.qty) || Number(line.qty) <= 0) return false;
        const variant = product.variants.find(v => v.id === line.variantId) || (product.variants.length === 1 ? product.variants[0] : null);
        return variant && variant.active && (!variant.managesStock || Number(variant.stock || 0) >= Number(line.qty))
          && (!product.availabilityDates?.length || dates.some(date => product.availabilityDates?.includes(date)));
      });
      if (!valid) { skipped++; continue; }
    } catch { skipped++; continue; }
    eligible++;
    if (dryRun) continue;

    const deliveryKey = `cart-recovery-${cart.id}-reminder-${stage}`;
    const claimAt = new Date().toISOString();
    let claimQuery = db.from('carritos_abandonados')
      .update({ recovery_delivery_status: 'sending', recovery_delivery_key: deliveryKey, recovery_delivery_started_at: claimAt, recovery_claimed_at: claimAt, recovery_delivery_channel: 'email', last_contact_error: null })
      .eq('id', cart.id)
      .eq('recovery_attempts', attempts)
      .eq('recovery_delivery_status', cart.recovery_delivery_status)
      .eq('recuperado', false);
    if (cart.recovery_delivery_status === 'sending') {
      claimQuery = claimQuery.lt('recovery_delivery_started_at', new Date(now - 15 * 60 * 1000).toISOString());
    }
    const { data: claimed, error: claimError } = await claimQuery.select('id').maybeSingle();
    if (claimError || !claimed) { skipped++; continue; }

    const expires = Math.floor(Date.now() / 1000) + 14 * 24 * 60 * 60;
    let recoveryUrl: string | undefined;
    try {
      const sig = recoverySignature(cart.id, expires);
      const origin = process.env.NEXT_PUBLIC_SITE_URL || 'https://lamanitodelvegano.cl';
      recoveryUrl = `${origin}/checkout?recuperar=${encodeURIComponent(cart.id)}&exp=${expires}&sig=${sig}`;
    } catch {
      await db.from('carritos_abandonados').update({ recovery_delivery_status: 'failed', last_contact_error: 'recovery_link_secret_missing' }).eq('id', cart.id).eq('recovery_delivery_key', deliveryKey);
      failed++;
      continue;
    }

    const result = await enviarEmail({
      to: cart.email,
      subject: stage === 1 ? 'Tu carrito sigue guardado 🌿' : '¿Te ayudo a terminar tu pedido? 🌱',
      html: plantillaCarritoAbandonado(String(cart.nombre || ''), cart.items as ItemCarrito[], Number(cart.subtotal || 0), recoveryUrl),
      idempotencyKey: deliveryKey,
    });
    if (result.ok) {
      const { error: updateError } = await db.from('carritos_abandonados').update({
        contactado: true,
        contacted_at: new Date().toISOString(),
        last_contact_channel: 'email',
        recovery_attempts: attempts + 1,
        recovery_delivery_status: 'sent',
        recovery_delivery_message_id: result.id,
        last_contact_error: null,
      }).eq('id', cart.id).eq('recovery_delivery_key', deliveryKey);
      if (updateError) {
        console.error('cart_recovery_persist_failed', { cartId: cart.id, resendId: result.id, reason: updateError.message });
        failed++;
      } else sent++;
    } else {
      await db.from('carritos_abandonados').update({ recovery_delivery_status: 'failed', last_contact_error: result.error }).eq('id', cart.id).eq('recovery_delivery_key', deliveryKey);
      failed++;
    }
  }

  return NextResponse.json({ ok: true, dryRun, reviewed: carts?.length || 0, eligible, sent, failed, skipped });
}
