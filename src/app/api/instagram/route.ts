import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { normalizeMetaInstagram, normalizeMetaMessenger } from '@/lib/messaging/normalize';
import { persistMessage, resolveBusinessUnitForMessage } from '@/lib/messaging/messages';
import { enrichInstagramMessageIdentity, persistInstagramIdentity } from '@/lib/messaging/instagram-identity';
import { verifyHmacAny } from '@/lib/messaging/signature';
import { maybeAutoReply } from '@/lib/ai/remy';
import { autoRegisterInstagramConversationSale, shouldAttemptInstagramAutoSale } from '@/lib/orders/instagram-auto-sale';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  const db = createSupabaseServiceClient();
  const { data: config } = await db
    .from('integraciones_secretas')
    .select('wa_verify_token')
    .eq('id', 'global')
    .maybeSingle();

  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN || config?.wa_verify_token;
  if (mode === 'subscribe' && token && expected && token === expected) {
    return new Response(challenge, { status: 200 });
  }

  return new Response('Verificación fallida', { status: 403 });
}

export async function POST(request: Request) {
  const arrayBuffer = await request.arrayBuffer();
  const rawBody = Buffer.from(arrayBuffer);
  const raw = rawBody.toString('utf8');
  const signature256 = request.headers.get('x-hub-signature-256');
  const primarySecret = process.env.META_APP_SECRET;
  const bridgeSecret = process.env.META_BRIDGE_APP_SECRET;
  const instagramSecret = process.env.META_INSTAGRAM_APP_SECRET;
  const validSignature = verifyHmacAny(rawBody, signature256, [
    primarySecret,
    bridgeSecret,
    instagramSecret,
  ]);
  if (!validSignature) {
    console.warn('instagram_webhook_signature_rejected', {
      signature256Present: Boolean(signature256),
      signature256FormatOk: /^sha256=[a-f0-9]{64}$/i.test(signature256 || ''),
      bodyBytes: rawBody.length,
    });
    return Response.json({ error: 'invalid_signature' }, { status: 401 });
  }

  let payload: any;
  try {
    payload = JSON.parse(raw);
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  if (payload?.object !== 'instagram' && payload?.object !== 'page') {
    return Response.json({ ok: true, ignored: true, stored: 0, duplicates: 0, ai_called: false, ai_replied: false, orders_synced: 0 });
  }

  const db = createSupabaseServiceClient();
  let stored = 0;
  let duplicates = 0;
  let aiCalled = 0;
  let aiReplied = 0;
  let ordersSynced = 0;
  const isInstagram = payload.object === 'instagram';
  const normalizedMessages = isInstagram ? normalizeMetaInstagram(payload) : normalizeMetaMessenger(payload);

  try {
    for (const normalizedMessage of normalizedMessages) {
      const businessUnitId = await resolveBusinessUnitForMessage(db, normalizedMessage);
      const identity = isInstagram
        ? await enrichInstagramMessageIdentity(db, businessUnitId, normalizedMessage)
        : { message: normalizedMessage, username: null, profileName: null };
      const message = identity.message;
      const result = await persistMessage(db, message);
      result.duplicate ? (duplicates += 1) : (stored += 1);

      if (isInstagram && result.conversationId && identity.username) {
        try {
          await persistInstagramIdentity(db, {
            customerId: result.customerId,
            conversationId: result.conversationId,
            externalUserId: message.external_user_id,
            username: identity.username,
            profileName: identity.profileName,
          });
        } catch (error) {
          console.error('instagram_identity_persist_failed', {
            conversationId: result.conversationId,
            reason: error instanceof Error ? error.message : 'unknown',
          });
        }
      }

      if (isInstagram && !result.duplicate && message.direction === 'inbound') {
        try {
          const ai = await maybeAutoReply(db, result, message);
          if (ai.called) aiCalled += 1;
          if (ai.replied) aiReplied += 1;
        } catch (error) {
          console.error('remy_instagram_auto_reply_failed', {
            conversationId: result.conversationId,
            messageId: result.messageId,
            reason: error instanceof Error ? error.message : 'unknown',
          });
        }
      }

      if (isInstagram && !result.duplicate && shouldAttemptInstagramAutoSale(message)) {
        try {
          const synced = await autoRegisterInstagramConversationSale(db, result.conversationId);
          console.info('instagram_autosale_result', {
            conversationId: result.conversationId,
            status: synced.status,
            missing: synced.missing || [],
            orderId: synced.orderId || null,
            paymentStatus: synced.paymentStatus || null,
          });
          if (synced.status === 'synced') ordersSynced += 1;
        } catch (error) {
          console.error('instagram_order_auto_sync_failed', {
            conversationId: result.conversationId,
            messageId: result.messageId,
            reason: error instanceof Error ? error.message : 'unknown',
          });
        }
      }
    }

    return Response.json({
      ok: true,
      stored,
      duplicates,
      ai_called: aiCalled > 0,
      ai_replied: aiReplied > 0,
      orders_synced: ordersSynced,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('meta_asset_not_connected')) {
      return Response.json({ ok: true, ignored: true, reason: 'asset_not_connected' }, { status: 200 });
    }
    console.error('instagram_webhook_persist_failed', {
      message: error instanceof Error ? error.message : 'unknown',
    });
    return Response.json({ error: 'persist_failed' }, { status: 500 });
  }
}
