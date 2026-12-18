import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

test('production browser and CAPI share the effective Christmas Meta dataset', () => {
  const config = read('src/lib/meta/effective-config.ts');
  const layout = read('src/app/layout.tsx');
  const capi = read('src/lib/meta/conversions-api.ts');
  assert.match(config, /1982469039131019/);
  assert.match(layout, /resolveMetaPixelId/);
  assert.match(capi, /resolveMetaPixelId/);
  assert.match(capi, /purchase_\$\{order\.id\}/);
  assert.match(capi, /VERCEL_ENV !== 'production'/);
  assert.match(config, /VERCEL_ENV === 'preview'/);
  assert.match(config, /if \(process\.env\.VERCEL_ENV === 'preview'\) return ''/);
});
