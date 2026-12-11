import type { NormalizedAttachment, NormalizedMessage } from './types';

export function normalizePhone(value: string) {
  const digits = value.replace(/\D/g, '');
  return digits.startsWith('56')
    ? digits
    : digits.length === 9 && digits.startsWith('9')
      ? `56${digits}`
      : digits;
}

function messageText(message: any): string | null {
  return message?.text?.body ?? message?.text ?? message?.button?.text ?? message?.postback?.title ?? message?.title ?? null;
}

function whatsAppMessageText(message: any): string | null {
  const type = String(message?.type || '');
  const typedPayload = type && message?.[type] && typeof message[type] === 'object' ? message[type] : null;
  return message?.text?.body ?? message?.button?.text ?? typedPayload?.caption ?? null;
}

function messageType(message: any): string {
  if (message?.type) return String(message.type);
  if (message?.attachments?.length) return String(message.attachments[0]?.type || 'attachment');
  if (message?.postback || message?.payload) return 'postback';
  if (message?.text) return 'text';
  return 'unknown';
}

function metaAttachments(message: any): NormalizedAttachment[] {
  const supported = new Set<NormalizedAttachment['type']>(['image', 'video', 'audio', 'file']);
  return (message?.attachments ?? []).map((attachment: any) => {
    const rawType = String(attachment?.type || '').toLowerCase();
    if (!supported.has(rawType as NormalizedAttachment['type'])) return { type: 'unsupported' };
    const url = typeof attachment?.payload?.url === 'string' ? attachment.payload.url : undefined;
    return url
      ? { type: rawType as NormalizedAttachment['type'], url }
      : { type: rawType as NormalizedAttachment['type'] };
  });
}

export function normalizeMetaWhatsApp(payload: any): NormalizedMessage[] {
  const normalized: NormalizedMessage[] = [];

  for (const entry of payload?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const value = change?.value ?? {};

      for (const message of value.messages ?? []) {
        const from = normalizePhone(String(message.from ?? ''));
        if (!from || !message.id) continue;

        normalized.push({
          channel: 'whatsapp',
          provider: 'meta',
          transport: 'cloud_api',
          provider_message_id: String(message.id),
          external_thread_id: from,
          external_user_id: from,
          direction: 'inbound',
          sender_type: 'customer',
          text: whatsAppMessageText(message),
          message_type: String(message.type ?? 'unknown'),
          sent_at: new Date(Number(message.timestamp ?? Date.now() / 1000) * 1000).toISOString(),
          raw_payload: { metadata: value.metadata, contacts: value.contacts, message },
          display_name: value.contacts?.[0]?.profile?.name ?? null,
        });
      }

      const echoIds = new Set<string>();
      const echoes = [
        ...(value.message_echoes ?? []),
        ...(value.smb_message_echoes ?? []),
      ];
      for (const echo of echoes) {
        const to = normalizePhone(String(echo.to ?? ''));
        const echoId = String(echo.id ?? '');
        if (!to || !echoId || echoIds.has(echoId)) continue;
        echoIds.add(echoId);

        normalized.push({
          channel: 'whatsapp',
          provider: 'meta',
          transport: 'cloud_api',
          provider_message_id: echoId,
          external_thread_id: to,
          external_user_id: to,
          direction: 'outbound',
          sender_type: 'human',
          text: whatsAppMessageText(echo),
          message_type: String(echo.type ?? 'unknown'),
          sent_at: new Date(Number(echo.timestamp ?? Date.now() / 1000) * 1000).toISOString(),
          raw_payload: { metadata: value.metadata, message_echo: echo, source: 'whatsapp_business_app' },
        });
      }

      for (const status of value.statuses ?? []) {
        if (!status.id) continue;
        const recipient = normalizePhone(String(status.recipient_id ?? ''));
        normalized.push({
          channel: 'whatsapp',
          provider: 'meta',
          transport: 'cloud_api',
          provider_message_id: `status:${status.id}:${status.status}`,
          external_thread_id: recipient,
          external_user_id: recipient,
          direction: 'outbound',
          sender_type: 'system',
          text: null,
          message_type: `status:${status.status}`,
          sent_at: new Date(Number(status.timestamp ?? Date.now() / 1000) * 1000).toISOString(),
          raw_payload: { metadata: value.metadata, status },
        });
      }
    }
  }

  return normalized;
}

export function normalizeMetaInstagram(payload: any): NormalizedMessage[] {
  const normalized: NormalizedMessage[] = [];
  if (payload?.object !== 'instagram') return normalized;

  for (const entry of payload?.entry ?? []) {
    const businessId = String(entry?.id ?? '');
    if (!businessId) continue;

    for (const event of entry?.messaging ?? []) {
      const senderId = String(event?.sender?.id ?? '');
      const recipientId = String(event?.recipient?.id ?? '');
      const message = event?.message;
      const postback = event?.postback;
      const mid = String(message?.mid ?? postback?.mid ?? `ig:${entry?.time ?? Date.now()}:${senderId}:${recipientId}`);
      if (!senderId || !recipientId || (!message && !postback)) continue;

      const outbound = senderId === businessId;
      const counterpartyId = outbound ? recipientId : senderId;
      if (!counterpartyId) continue;

      const eventBody = message ?? postback;
      const text = messageText(eventBody);
      const type = postback ? 'postback' : messageType(eventBody);
      const attachments = message ? metaAttachments(message) : [];
      const timestamp = Number(event?.timestamp ?? entry?.time ?? Date.now());
      const referral = event?.referral && typeof event.referral === 'object' ? event.referral : null;

      normalized.push({
        channel: 'instagram',
        provider: 'meta',
        transport: 'instagram_api',
        provider_message_id: mid,
        external_thread_id: counterpartyId,
        external_user_id: counterpartyId,
        direction: outbound ? 'outbound' : 'inbound',
        sender_type: outbound ? 'human' : 'customer',
        text,
        message_type: type,
        attachments,
        sent_at: new Date(timestamp > 10_000_000_000 ? timestamp : timestamp * 1000).toISOString(),
        raw_payload: {
          business_instagram_id: businessId,
          event,
          referral,
          is_echo: Boolean(message?.is_echo) || outbound,
        },
        display_name: null,
      });
    }
  }

  return normalized;
}

export function normalizeMetaMessenger(payload: any): NormalizedMessage[] {
  const normalized: NormalizedMessage[] = [];
  if (payload?.object !== 'page') return normalized;

  for (const entry of payload?.entry ?? []) {
    const pageId = String(entry?.id ?? '');
    if (!pageId) continue;

    for (const event of entry?.messaging ?? []) {
      const senderId = String(event?.sender?.id ?? '');
      const recipientId = String(event?.recipient?.id ?? '');
      const message = event?.message;
      const postback = event?.postback;
      if (!senderId || !recipientId || (!message && !postback)) continue;

      const outbound = Boolean(message?.is_echo) || senderId === pageId;
      const counterpartyId = outbound ? recipientId : senderId;
      if (!counterpartyId) continue;

      const eventBody = message ?? postback;
      const timestamp = Number(event?.timestamp ?? entry?.time ?? Date.now());
      const mid = String(message?.mid ?? postback?.mid ?? `fb:${timestamp}:${senderId}:${recipientId}`);
      const attachments = message ? metaAttachments(message) : [];

      normalized.push({
        channel: 'messenger',
        provider: 'meta',
        transport: 'messenger_api',
        provider_message_id: mid,
        external_thread_id: counterpartyId,
        external_user_id: counterpartyId,
        direction: outbound ? 'outbound' : 'inbound',
        sender_type: outbound ? 'human' : 'customer',
        text: messageText(eventBody),
        message_type: postback ? 'postback' : messageType(eventBody),
        attachments,
        sent_at: new Date(timestamp > 10_000_000_000 ? timestamp : timestamp * 1000).toISOString(),
        raw_payload: { business_page_id: pageId, event, is_echo: outbound },
        display_name: event?.sender?.name ? String(event.sender.name) : null,
      });
    }
  }

  return normalized;
}

export function normalizeBaileys(payload: any): NormalizedMessage {
  const phone = normalizePhone(String(payload.phone ?? payload.remoteJid ?? ''));
  return {
    channel: 'whatsapp',
    provider: 'whatsapp_web',
    transport: 'baileys',
    provider_message_id: String(payload.messageId),
    external_thread_id: phone,
    external_user_id: phone,
    direction: payload.fromMe ? 'outbound' : 'inbound',
    sender_type: payload.fromMe ? 'human' : 'customer',
    text: payload.text ?? null,
    message_type: 'text',
    sent_at: new Date(payload.timestamp).toISOString(),
    raw_payload: payload,
    display_name: payload.pushName ?? null,
  };
}
