/**
 * Single source of truth for the production web dataset.
 *
 * Production must not silently fall back to the value stored in the legacy
 * admin row: that row is what caused browser and server events to drift to
 * the old dataset. Preview/development may still use an explicitly supplied
 * value so isolated environments remain testable.
 */
export const EFFECTIVE_PRODUCTION_META_PIXEL_ID = '1982469039131019';

function clean(value: unknown) {
  const candidate = String(value || '').trim();
  return /^\d{10,20}$/.test(candidate) ? candidate : '';
}

export function resolveMetaPixelId(databaseValue?: unknown) {
  if (process.env.VERCEL_ENV === 'production') return EFFECTIVE_PRODUCTION_META_PIXEL_ID;
  return clean(process.env.META_PIXEL_ID) || clean(databaseValue) || EFFECTIVE_PRODUCTION_META_PIXEL_ID;
}

export function isEffectiveProductionMetaPixelId(value: unknown) {
  return clean(value) === EFFECTIVE_PRODUCTION_META_PIXEL_ID;
}
