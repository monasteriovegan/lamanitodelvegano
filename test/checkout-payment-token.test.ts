import test from 'node:test';
import assert from 'node:assert/strict';
import { signCheckoutPayment, validCheckoutPayment, cardAttemptKey } from '../src/lib/payments/checkout-payment-token.ts';

test('checkout payment capability is bound to the exact order, amount and expiration', () => {
  const now = 1_800_000_000_000;
  const token = signCheckoutPayment('189', 1000, now, 'test-only-key');
  assert.equal(validCheckoutPayment('189', 1000, token, now, 'test-only-key'), true);
  assert.equal(validCheckoutPayment('190', 1000, token, now, 'test-only-key'), false);
  assert.equal(validCheckoutPayment('189', 999, token, now, 'test-only-key'), false);
  assert.equal(validCheckoutPayment('189', 1000, token, now + 31 * 60000, 'test-only-key'), false);
  assert.equal(validCheckoutPayment('189', 1000, token, now, 'wrong-key'), false);
  assert.equal(validCheckoutPayment('189', 1000, token.slice(0, -1), now, 'test-only-key'), false);
  assert.equal(validCheckoutPayment('189', 1000, token, now, ''), false);
});

test('card retries use a deterministic per-order, per-card-token idempotency key', () => {
  const key = cardAttemptKey(189, 'test-token');
  assert.equal(key.length, 64);
  assert.equal(key, cardAttemptKey(189, 'test-token'));
  assert.notEqual(key, cardAttemptKey(190, 'test-token'));
  assert.notEqual(key, cardAttemptKey(189, 'different-token'));
});
