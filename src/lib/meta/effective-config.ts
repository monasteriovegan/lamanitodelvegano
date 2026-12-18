/** Single source of truth for the production Meta web dataset. */
export const EFFECTIVE_PRODUCTION_META_PIXEL_ID = '1982469039131019';

function clean(value: unknown) {
  const candidate = String(value || '').trim();
  return /^\d{10,20}$/.test(candidate) ? candidate : '';
}

export function resolveMetaPixelId(databaseValue?: unknown) {
  if (process.env.VERCEL_ENV === 'production') {
    return EFFECTIVE_PRODUCTION_META_PIXEL_ID;
  }
  if (process.env.VERCEL_ENV === 'preview') return '';
  return clean(process.env.META_PIXEL_ID) || clean(databaseValue) || EFFECTIVE_PRODUCTION_META_PIXEL_ID;
}

export function isEffectiveProductionMetaPixelId(value: unknown) {
  return clean(value) === EFFECTIVE_PRODUCTION_META_PIXEL_ID;
}
