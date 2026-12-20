// Store only campaign parameters observed on the storefront; never invent a click.
const STORAGE_KEY = 'lmv_cart_attribution_v2';
export const ATTRIBUTION_TTL = 7 * 24 * 60 * 60 * 1000;
const TAGS = ['fbclid', 'gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
type Attribution = Record<string, string>;
export type AttributionTouch = { capturedAt: number; fields: Attribution };

function readCookie(cookies: string, key: string) {
  const raw = cookies.split(';').map((v) => v.trim()).find((v) => v.startsWith(key + '='))?.slice(key.length + 1);
  try { return raw ? decodeURIComponent(raw) : ''; } catch { return ''; }
}
function safeUrl(raw: string) {
  try {
    const url = new URL(raw);
    return ['http:', 'https:'].includes(url.protocol) ? url.origin + url.pathname : '';
  } catch { return ''; }
}
function validFbc(value: string, now: number) {
  const match = /^fb\.\d+\.(\d{13})\.([^\s]+)$/.exec(value);
  return match && Number(match[1]) <= now && now - Number(match[1]) <= ATTRIBUTION_TTL ? match[3] : '';
}
export function resolveAttribution(input: {
  href: string; referrer: string; cookies: string; now: number; previous?: AttributionTouch | null;
}): { touch: AttributionTouch | null; attribution: Attribution } {
  const { href, referrer, cookies, now, previous } = input;
  const url = new URL(href);
  const tags: Attribution = {};
  for (const key of TAGS) {
    const value = url.searchParams.get(key);
    if (value && value.length <= 1024 && (key !== 'fbclid' || !/\s/.test(value))) tags[key] = value;
  }
  const prior = previous && Number.isFinite(previous.capturedAt) && previous.capturedAt <= now &&
    now - previous.capturedAt <= ATTRIBUTION_TTL && previous.fields && typeof previous.fields === 'object'
    ? previous : null;
  const sameTouch = prior && Object.keys(tags).length > 0 && TAGS.every((key) => (tags[key] || '') === (prior.fields[key] || ''));
  let touch = prior;
  if (Object.keys(tags).length && !sameTouch) {
    touch = { capturedAt: now, fields: { ...tags, landing_url: safeUrl(href), referrer: safeUrl(referrer) } };
  }
  const attribution: Attribution = touch ? { ...touch.fields } : { landing_url: safeUrl(href), referrer: safeUrl(referrer) };
  // Read the real Pixel cookie at checkout as it may have been set after landing.
  const fbp = readCookie(cookies, '_fbp');
  if (/^fb\.\d+\.\d{13}\.\d+$/.test(fbp)) attribution.fbp = fbp;
  const fbc = readCookie(cookies, '_fbc');
  const cookieClick = validFbc(fbc, now);
  if (attribution.fbclid && touch) {
    // Format an actually observed click ID, preserving its original timestamp.
    attribution.fbc = cookieClick === attribution.fbclid
      ? fbc
      : 'fb.' + (url.hostname.startsWith('www.') ? '2' : '1') + '.' + touch.capturedAt + '.' + attribution.fbclid;
  } else if (cookieClick && !touch) {
    // A real cookie is a match key, not proof that this order came from an ad.
    attribution.fbc = fbc;
  }
  return { touch, attribution };
}

let inMemoryTouch: AttributionTouch | null = null;
export function captureStorefrontAttribution(): Attribution {
  if (typeof window === 'undefined') return {};
  try {
    let previous = inMemoryTouch;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as AttributionTouch;
        if (!previous || stored.capturedAt >= previous.capturedAt) previous = stored;
      }
    } catch { /* Storage blocked: same-page navigation still uses memory. */ }
    let cookies = '';
    try { cookies = document.cookie; } catch { /* No cookie access. */ }
    const result = resolveAttribution({
      href: window.location.href, referrer: document.referrer, cookies, now: Date.now(), previous,
    });
    inMemoryTouch = result.touch;
    try {
      if (result.touch) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(result.touch));
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch { /* Attribution must never block checkout. */ }
    return result.attribution;
  } catch { return {}; }
}
