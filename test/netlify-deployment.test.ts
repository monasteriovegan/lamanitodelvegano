import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Netlify ejecuta el build de Next.js con Node 24 y conserva la reversión de Vercel', () => {
  const config = readFileSync(new URL('netlify.toml', root), 'utf8');

  assert.match(config, /command\s*=\s*["']npm run build["']/);
  assert.match(config, /NODE_VERSION\s*=\s*["']24["']/);
  assert.ok(existsSync(new URL('vercel.json', root)));
});

test('la configuración de Netlify nunca contiene secretos de producción', () => {
  const config = readFileSync(new URL('netlify.toml', root), 'utf8');

  assert.doesNotMatch(
    config,
    /(SUPABASE_SERVICE_ROLE_KEY|META_APP_SECRET|GATEWAY_SHARED_SECRET)\s*=\s*["'][^"']+["']/,
  );
});
