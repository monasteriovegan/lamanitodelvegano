import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

function read(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

test('checkout associates one cart to one order without recovering it before payment', () => {
  const route = read('src/app/api/checkout/route.ts');
  assert.match(route, /associateCartWithOrder/);
  assert.match(route, /cartId: body\.carritoId/);
  assert.match(route, /order_id: input\.orderId/);
  assert.doesNotMatch(route, /update\(\{ recuperado: true \}\)/);
});

test('Mercado Pago keeps the cart on failure and recovers it only after paid webhook', () => {
  const checkout = read('src/app/checkout/page.tsx');
  const webhook = read('src/app/api/pagos/mercadopago-webhook/route.ts');
  assert.doesNotMatch(checkout, /clearCart\(\);\s*window\.location\.href = pagoData\.init_point/);
  assert.match(checkout, /carritoId: savedCartId\.current/);
  assert.match(webhook, /markCartRecoveredForPaidOrder/);
  assert.match(webhook, /effectiveStatus === 'paid'/);
});

test('abandoned-cart automation claims rows before sending and releases the claim', () => {
  const cron = read('src/app/api/cron/carritos-abandonados/route.ts');
  assert.match(cron, /claimCart/);
  assert.match(cron, /recovery_claim_token/);
  assert.match(cron, /\.eq\('recovery_claim_token', claimToken\)/);
  assert.match(cron, /recovery_attempts/);
  assert.match(cron, /recovery_delivery_status/);
  assert.match(cron, /orderIsPaid/);
  assert.match(cron, /persist_failed_after_send/);
  assert.match(cron, /send_uncertain/);
  assert.match(cron, /recovery_delivery_status: 'sending'/);
  assert.match(cron, /abandoned-cart:\$\{String\(carrito\.id\)\}:email/);
  assert.match(cron, /gte\('last_activity_at', new Date\(Date\.now\(\) - SERVICE_WINDOW_MS\)/);
  assert.match(cron, /cartHasAvailableProducts/);
});

test('cart identity never treats missing email or phone as a match', () => {
  const checkout = read('src/app/api/checkout/route.ts');
  assert.match(checkout, /Boolean\(data && \(normalizedEmail \|\| normalizedPhone\)/);
  assert.match(checkout, /Boolean\(data\.email\)/);
  assert.match(checkout, /Boolean\(data\.telefono\)/);
});

test('email recovery uses provider idempotency and preserves uncertain delivery', () => {
  const email = read('src/lib/email/resend.ts');
  const checkout = read('src/app/api/checkout/route.ts');
  const status = read('src/app/api/admin/meta/capi-status/route.ts');
  assert.match(email, /Idempotency-Key/);
  assert.match(email, /delivery: 'unknown'/);
  assert.match(checkout, /order-confirmation:\$\{Number\(pedido\.id\)\}/);
  assert.match(status, /read_probe_not_authoritative/);
  assert.match(status, /writeAuthorization/);
  assert.match(checkout, /gte\('last_activity_at', recentSince\)/);
});

test('public checkout tracing cannot forge payment or attach a foreign order', () => {
  const route = read('src/app/api/checkout/stage/route.ts');
  assert.match(route, /PUBLIC_CHECKOUT_STAGES/);
  assert.match(route, /checkout_stage_identity_not_client_writable/);
  assert.match(route, /cartId: null/);
  assert.match(route, /orderId: null/);
  assert.doesNotMatch(route, /const orderId = Number/);
});

test('checkout availability exposes a visible retry path', () => {
  const checkout = read('src/app/checkout/page.tsx');
  assert.match(checkout, /setDatesError/);
  assert.match(checkout, /Reintentar/);
  assert.match(checkout, /availability_failed/);
});

test('checkout trace has a service-side deduplication key and additive migration', () => {
  const tracing = read('src/lib/checkout/tracing.ts');
  const migration = read('supabase/migrations/20261215010000_checkout_recovery_and_trace.sql');
  assert.match(tracing, /onConflict: 'business_unit_id,event_id'/);
  assert.match(migration, /create table if not exists public\.checkout_stage_events/);
  assert.match(migration, /carritos_abandonados[\s\S]*order_id|alter table public\.carritos_abandonados/i);
});
