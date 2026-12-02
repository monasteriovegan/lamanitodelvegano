import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('Netlify ejecuta el build de Next.js con Node 24 y conserva Vercel', () => {
  const config = readFileSync(new URL('netlify.toml', root), 'utf8');
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));

  assert.match(config, /command\s*=\s*["']npm run build["']/);
  assert.match(config, /NODE_VERSION\s*=\s*["']24["']/);
  assert.equal(pkg.scripts.build, 'next build');
  assert.ok(existsSync(new URL('vercel.json', root)));
});

test('la configuración de Netlify nunca contiene secretos de producción', () => {
  const config = readFileSync(new URL('netlify.toml', root), 'utf8');

  assert.doesNotMatch(
    config,
    /(SUPABASE_SERVICE_ROLE_KEY|META_APP_SECRET|GATEWAY_SHARED_SECRET)\s*=\s*["'][^"']+["']/,
  );
});

test('Next.js fija la raíz del proyecto para builds aislados de Netlify', () => {
  const config = readFileSync(new URL('next.config.ts', root), 'utf8');

  assert.match(config, /turbopack\s*:\s*\{/);
  assert.match(config, /root\s*:\s*projectRoot/);
  assert.match(config, /fileURLToPath\(import\.meta\.url\)/);
});

test('Netlify usa el middleware Edge compatible y no el proxy Node defectuoso', () => {
  const middlewareUrl = new URL('src/middleware.ts', root);

  assert.ok(existsSync(middlewareUrl));
  assert.equal(existsSync(new URL('src/proxy.ts', root)), false);
  assert.match(readFileSync(middlewareUrl, 'utf8'), /export async function middleware/);
});

test('el build de emergencia no depende de descargar Google Fonts', () => {
  const layout = readFileSync(new URL('src/app/layout.tsx', root), 'utf8');
  const styles = readFileSync(new URL('src/app/globals.css', root), 'utf8');

  assert.doesNotMatch(layout, /next\/font\/google/);
  assert.match(styles, /--font-syne\s*:/);
  assert.match(styles, /--font-space-grotesk\s*:/);
  assert.match(styles, /--font-fraunces\s*:/);
});
