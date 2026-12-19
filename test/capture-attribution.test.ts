import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeAttribution } from '../src/lib/analytics/capture-attribution.ts';
const t = Date.parse('2026-12-19T15:00:00Z');
test('captures campaign on landing and preserves it through untagged checkout', () => {
  const first = mergeAttribution({}, 'https://example.com/?utm_source=meta&utm_campaign=navidad&fbclid=abc&secret=do-not-store', '', '', t);
  assert.equal(first.utm_campaign, 'navidad');
  assert.equal(first.fbc, 'fb.1.' + t + '.abc');
  assert.ok(!first.landing_url.includes('secret'));
  const checkout = mergeAttribution(first, 'https://example.com/checkout', '', '_fbp=fb.1.100.123', t + 1000);
  assert.equal(checkout.fbclid, 'abc');
  assert.equal(checkout.fbp, 'fb.1.100.123');
  assert.equal(checkout.utm_campaign, 'navidad');
  assert.equal(checkout.landing_url, first.landing_url);
});
test('new campaign does not inherit the old Meta click', () => {
  const first = mergeAttribution({}, 'https://example.com/?fbclid=abc&utm_source=meta', '', '', t);
  const second = mergeAttribution(first, 'https://example.com/?utm_source=google', '', '_fbc=fb.1.100.abc', t + 1000);
  assert.equal(second.fbclid, undefined);
  assert.equal(second.fbc, undefined);
});
test('expired or organic traffic does not invent campaign or click', () => {
  const first = mergeAttribution({}, 'https://example.com/?fbclid=abc', '', '', t);
  const second = mergeAttribution(first, 'https://example.com/checkout', '', '', t + 8*86400000);
  assert.equal(second.fbclid, undefined);
  assert.equal(second.fbc, undefined);
});
test('repeat render retains original click timestamp', () => {
  const url = 'https://example.com/?fbclid=abc';
  const first = mergeAttribution({}, url, '', '', t);
  const repeat = mergeAttribution(first, url, '', '', t+2000);
  assert.equal(repeat.fbc, first.fbc);
  assert.equal(repeat.last_touch_at, first.last_touch_at);
});
