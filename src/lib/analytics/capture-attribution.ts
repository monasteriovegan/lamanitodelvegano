const STORAGE_KEY = 'lmv_cart_attribution';
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TAGS = ['fbclid', 'gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;

export type Attribution = Record<string, string>;

function cookieValue(cookie: string, name: string): string {
  const part = cookie.split(';').map(x => x.trim()).find(x => x.startsWith(name + '='));
  return part?.slice(name.length + 1) || '';
}

export function mergeAttribution(previous: Attribution, href: string, referrer: string, cookie: string, now = Date.now()): Attribution {
  const url = new URL(href);
  const incoming: Attribution = {};
  const sanitized = new URL(url.origin + url.pathname);
  for (const key of TAGS) {
    const value = url.searchParams.get(key);
    if (value && value.length <= 512) {
      incoming[key] = value;
      sanitized.searchParams.set(key, value);
    }
  }
  const savedAt = Date.parse(previous.last_touch_at || '');
  const valid = Number.isFinite(savedAt) && savedAt <= now && now - savedAt <= TTL_MS;
  const existing = valid ? previous : {};
  const tagged = Object.keys(incoming).length > 0;
  const changed = tagged && Object.entries(incoming).some(([k, v]) => existing[k] !== v);
  const time = new Date(now).toISOString();
  const result: Attribution = changed ? {
    ...incoming,
    landing_url: sanitized.toString(),
    referrer: referrer ? referrer.split(/[?#]/)[0] : '',
    first_touch_at: existing.first_touch_at || time,
    last_touch_at: time,
  } : { ...existing };

  // Never invent an fbp; read Meta's actual first-party cookie.
  const fbp = cookieValue(cookie, '_fbp');
  if (fbp && /^fb\.\d+\.\d+\.\d+$/.test(fbp)) result.fbp = fbp;
  if (changed && incoming.fbclid) {
    const fbc = cookieValue(cookie, '_fbc');
    result.fbc = fbc.endsWith('.' + incoming.fbclid) ? fbc : 'fb.1.' + now + '.' + incoming.fbclid;
  } else if (!changed && result.fbclid && !result.fbc) {
    const fbc = cookieValue(cookie, '_fbc');
    if (fbc.endsWith('.' + result.fbclid)) result.fbc = fbc;
  }
  return result;
}

export function captureAttribution(): Attribution {
  if (typeof window === 'undefined') return {};
  try {
    let saved: Attribution = {};
    try {
      const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) saved = parsed;
    } catch { /* malformed/blocked storage must not break checkout */ }
    const result = mergeAttribution(saved, window.location.href, document.referrer, document.cookie);
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(result)); } catch { /* storage disabled */ }
    return result;
  } catch { return {}; }
}
