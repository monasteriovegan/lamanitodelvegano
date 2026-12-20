import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ATTRIBUTION_TTL, resolveAttribution, captureStorefrontAttribution } from '../src/lib/analytics/attribution.ts';

const now = 1797720000000;
const landing = 'https://lamanitodelvegano.cl/productos/trio?utm_source=meta&utm_medium=paid_social&utm_campaign=navidad&utm_content=trio&fbclid=RealClick_1';
const checkout = 'https://lamanitodelvegano.cl/checkout';
const run = (href: string, previous = null as ReturnType<typeof resolveAttribution>['touch'], cookies = '', time = now) =>
  resolveAttribution({ href, previous, cookies, now: time, referrer: '' });

test('landing carries campaign and original click into checkout after SPA navigation', () => {
  const first = run(landing);
  const second = run('https://lamanitodelvegano.cl/productos/otro', first.touch, '', now + 10);
  const third = run(checkout, second.touch, '_fbp=fb.1.1797720000000.1234', now + 1000);
  assert.equal(third.attribution.utm_campaign, 'navidad');
  assert.equal(third.attribution.utm_content, 'trio');
  assert.equal(third.attribution.landing_url, 'https://lamanitodelvegano.cl/productos/trio');
  assert.equal(third.attribution.fbc, 'fb.1.1797720000000.RealClick_1');
  assert.equal(third.attribution.fbp, 'fb.1.1797720000000.1234');
  assert.equal(third.touch?.capturedAt, now);
});
test('real matching Pixel cookie takes precedence; stale different click never replaces actual click', () => {
  const first = run(landing);
  assert.equal(run(checkout, first.touch, '_fbc=fb.1.1797720000000.RealClick_1').attribution.fbc, 'fb.1.1797720000000.RealClick_1');
  assert.equal(run(checkout, first.touch, '_fbc=fb.1.1797720000000.OldClick').attribution.fbc, 'fb.1.1797720000000.RealClick_1');
});
test('new tagged touch replaces previous campaign and click without mixing platforms', () => {
  const first = run(landing);
  const next = run('https://lamanitodelvegano.cl/?utm_source=google&gclid=GoogleClick', first.touch, '_fbc=fb.1.1797720000000.RealClick_1', now + 1000);
  assert.equal(next.attribution.utm_source, 'google');
  assert.equal(next.attribution.gclid, 'GoogleClick');
  assert.equal(next.attribution.fbclid, undefined);
  assert.equal(next.attribution.fbc, undefined);
  assert.equal(next.attribution.utm_campaign, undefined);
});
test('expired touches do not keep attributing direct visits; no synthetic identifiers', () => {
  const first = run(landing);
  const direct = run(checkout, first.touch, '', now + ATTRIBUTION_TTL + 1);
  assert.equal(direct.touch, null);
  assert.equal(direct.attribution.utm_source, undefined);
  assert.equal(direct.attribution.fbc, undefined);
  assert.equal(run(checkout).attribution.fbp, undefined);
});
test('untagged navigation and re-render do not extend attribution lifetime', () => {
  const first = run(landing);
  assert.equal(run(landing, first.touch, '', now + 4000).touch?.capturedAt, now);
  assert.equal(run(checkout, first.touch, '', now + 4000).touch?.capturedAt, now);
});
test('fbp cookie can match without classifying an untagged customer as paid', () => {
  const direct = run(checkout, null, '_fbp=fb.1.1797720000000.1234');
  assert.equal(direct.attribution.fbp, 'fb.1.1797720000000.1234');
  assert.equal(direct.attribution.utm_medium, undefined);
});

test('browser wrapper survives unavailable storage and preserves the actual click across navigation', () => {
  const fakeWindow = { location: { href: landing }, get localStorage() { throw new Error('blocked'); } };
  const fakeDocument = { referrer: '', cookie: '' };
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
    assert.equal(captureStorefrontAttribution().utm_content, 'trio');
    fakeWindow.location.href = checkout;
    fakeDocument.cookie = '_fbp=fb.1.1797720000000.1234';
    const payload = captureStorefrontAttribution();
    assert.equal(payload.fbclid, 'RealClick_1');
    assert.equal(payload.utm_campaign, 'navidad');
    assert.equal(payload.fbp, 'fb.1.1797720000000.1234');
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
