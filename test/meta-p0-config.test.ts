import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  EFFECTIVE_PRODUCTION_META_PIXEL_ID,
  resolveMetaPixelId,
} from '../src/lib/meta/effective-config.ts';

const capiSource = readFileSync('src/lib/meta/conversions-api.ts', 'utf8');
const analyticsSource = readFileSync('src/lib/analytics/client.ts', 'utf8');

test('production forces the audited effective Meta dataset', () => {
  const previousEnvironment = process.env.VERCEL_ENV;
  const previousPixel = process.env.META_PIXEL_ID;
  process.env.VERCEL_ENV = 'production';
  process.env.META_PIXEL_ID = '1685230093261940';
  try {
    assert.equal(resolveMetaPixelId('1685230093261940'), EFFECTIVE_PRODUCTION_META_PIXEL_ID);
    assert.equal(EFFECTIVE_PRODUCTION_META_PIXEL_ID, '1982469039131019');
  } finally {
    if (previousEnvironment === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousEnvironment;
    if (previousPixel === undefined) delete process.env.META_PIXEL_ID;
    else process.env.META_PIXEL_ID = previousPixel;
  }
});

test('browser and server keep Purchase deduplication and block test events in production', () => {
  assert.match(analyticsSource, /eventID: eventId/);
  assert.match(capiSource, /event_id: eventId/);
  assert.match(capiSource, /process\.env\.VERCEL_ENV !== 'production'/);
  assert.match(capiSource, /safeEventSourceUrl/);
});
