type MessageLike = {
  channel: string;
  raw_payload: unknown;
};

export type MetaAssetReference = {
  assetType: 'instagram_account' | 'whatsapp_phone_number' | 'page';
  externalId: string;
};

type MetaConnectionResolution = {
  business_unit_id?: unknown;
  status?: unknown;
};

export type MetaAssetResolutionRow = {
  business_unit_id?: unknown;
  meta_connections?: MetaConnectionResolution | MetaConnectionResolution[] | null;
};

export function activeMetaAssetBusinessUnit(row: MetaAssetResolutionRow | null): string | null {
  const businessUnitId = String(row?.business_unit_id || '').trim();
  if (!businessUnitId) return null;

  const relation = row?.meta_connections;
  const connection = Array.isArray(relation) ? relation[0] : relation;
  if (!connection || connection.status !== 'active') return null;
  if (String(connection.business_unit_id || '').trim() !== businessUnitId) return null;

  return businessUnitId;
}

export function metaAssetReference(message: MessageLike): MetaAssetReference | null {
  const payload = message.raw_payload as {
    business_instagram_id?: unknown;
    business_page_id?: unknown;
    metadata?: { phone_number_id?: unknown };
  } | null;

  if (message.channel === 'instagram') {
    const externalId = String(payload?.business_instagram_id || '').trim();
    return externalId ? { assetType: 'instagram_account', externalId } : null;
  }

  if (message.channel === 'messenger') {
    const externalId = String(payload?.business_page_id || '').trim();
    return externalId ? { assetType: 'page', externalId } : null;
  }

  if (message.channel === 'whatsapp') {
    const externalId = String(payload?.metadata?.phone_number_id || '').trim();
    return externalId ? { assetType: 'whatsapp_phone_number', externalId } : null;
  }

  return null;
}

/**
 * The legacy WhatsApp Cloud API configuration is single-business. It may be
 * used only when a signed webhook's receiving number matches both the
 * Supabase-configured phone ID and the Vercel phone ID. This
 * does not create a fallback for Instagram, Messenger, or unknown numbers.
 */
export function matchesConfiguredLegacyWhatsAppAsset(input: {
  message: MessageLike;
  databasePhoneNumberId?: unknown;
  environmentPhoneNumberId?: unknown;
}): boolean {
  if (input.message.channel !== 'whatsapp') return false;
  const receivedId = metaAssetReference(input.message)?.externalId || '';
  const databaseId = String(input.databasePhoneNumberId || '').trim();
  const environmentId = String(input.environmentPhoneNumberId || '').trim();
  if (!receivedId || !databaseId || !environmentId) return false;
  return receivedId === databaseId && databaseId === environmentId;
}
