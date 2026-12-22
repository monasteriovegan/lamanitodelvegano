import 'server-only';
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { NormalizedMessage } from '@/lib/messaging/types';
import { parseDeliveryCommand } from './delivery-command';

const BUCKET = 'delivery-proofs';
const MAX_BYTES = 10 * 1024 * 1024;
const MIME_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function allowedMediaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && ['facebook.com', 'fbcdn.net', 'fbsbx.com'].some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch { return false; }
}

async function downloadImage(id: string, token: string) {
  if (!/^\d+$/.test(id)) throw new Error('invalid_media_id');
  const version = process.env.META_GRAPH_VERSION || 'v26.0';
  const metadataResponse = await fetch(`https://graph.facebook.com/${encodeURIComponent(version)}/${id}`, {
    headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!metadataResponse.ok) throw new Error('media_metadata_failed');
  const metadata = await metadataResponse.json();
  const mime = String(metadata.mime_type || '').split(';')[0].toLowerCase();
  if (!MIME_EXT[mime] || Number(metadata.file_size || 0) > MAX_BYTES || !allowedMediaUrl(String(metadata.url || ''))) {
    throw new Error('unsupported_delivery_media');
  }
  const response = await fetch(String(metadata.url), {
    headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (!response.ok || !response.body) throw new Error('media_download_failed');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); throw new Error('media_too_large'); }
    chunks.push(value);
  }
  if (!size) throw new Error('empty_media');
  return { bytes: Buffer.concat(chunks), mime, ext: MIME_EXT[mime] };
}

/** Returns true for courier delivery commands and their associated photos. */
export async function handleWhatsAppDeliveryProof(db: SupabaseClient, message: NormalizedMessage): Promise<boolean> {
  if (message.channel !== 'whatsapp' || message.provider !== 'meta' || message.transport !== 'cloud_api'
      || message.direction !== 'inbound' || !['text', 'image'].includes(message.message_type)) return false;
  const orderId = parseDeliveryCommand(message.text);
  if (message.message_type === 'text' && !orderId) return false;

  const phone = message.external_user_id;
  const { data: courier, error: courierError } = await db.from('delivery_couriers')
    .select('phone').eq('phone', phone).eq('active', true).maybeSingle();
  if (courierError) throw courierError;
  if (!courier) return false;

  if (message.message_type === 'text') {
    const { data: order, error } = await db.from('pedidos').select('id').eq('id', orderId!).maybeSingle();
    if (error) throw error;
    if (!order) return true;
    const { error: insertError } = await db.from('delivery_intents').upsert({
      message_id: message.provider_message_id, phone, pedido_id: orderId, sent_at: message.sent_at,
    }, { onConflict: 'message_id', ignoreDuplicates: true });
    if (insertError) throw insertError;
    return true;
  }

  const { data: existing, error: existingError } = await db.from('delivery_proofs')
    .select('message_id').eq('message_id', message.provider_message_id).maybeSingle();
  if (existingError) throw existingError;
  if (existing) return true;
  if (!orderId) {
    const since = new Date(Date.parse(message.sent_at) - 15 * 60 * 1000).toISOString();
    const { data: intents, error } = await db.from('delivery_intents').select('pedido_id')
      .eq('phone', phone).gte('sent_at', since).lte('sent_at', message.sent_at).limit(100);
    if (error) throw error;
    if (!intents?.length) return true;
  }
  const raw = message.raw_payload as { message?: { image?: { id?: string } } };
  const mediaId = String(raw?.message?.image?.id || '');
  const { data: config, error: configError } = await db.from('integraciones_secretas')
    .select('wa_access_token').eq('id', 'global').maybeSingle();
  if (configError || !config?.wa_access_token) throw new Error('delivery_media_token_missing');
  const image = await downloadImage(mediaId, String(config.wa_access_token));
  const digest = createHash('sha256').update(message.provider_message_id).digest('hex');
  const path = `${digest}.${image.ext}`;
  const { error: uploadError } = await db.storage.from(BUCKET).upload(path, image.bytes, {
    contentType: image.mime, upsert: false, cacheControl: '0',
  });
  if (uploadError) {
    // A previous attempt may have uploaded successfully before the database transaction.
    const { data: signed, error } = await db.storage.from(BUCKET).createSignedUrl(path, 60);
    if (error || !signed?.signedUrl) throw new Error('delivery_proof_upload_failed');
  }
  const { error } = await db.rpc('confirm_whatsapp_delivery', {
    p_phone: phone, p_message: message.provider_message_id, p_sent_at: message.sent_at,
    p_order: orderId, p_path: path,
  });
  if (error) throw new Error('delivery_confirmation_failed');
  return true;
}
