import test from 'node:test';
import assert from 'node:assert/strict';
import { cartReminderStage, recoverySignature, validRecoverySignature } from '../src/lib/cart/recovery.ts';

test('cart reminders are due once at 30 minutes and once at 3 hours', () => {
  assert.equal(cartReminderStage(0, 29 * 60 * 1000), null);
  assert.equal(cartReminderStage(0, 30 * 60 * 1000), 1);
  assert.equal(cartReminderStage(1, 179 * 60 * 1000), null);
  assert.equal(cartReminderStage(1, 180 * 60 * 1000), 2);
  assert.equal(cartReminderStage(2, 8 * 60 * 60 * 1000), null);
});

test('recovery links are signed, expire, and cannot be reused with altered cart IDs', () => {
  const expires = 1_800_050_000;
  const sig = recoverySignature('cart-a', expires, 'test-secret');
  assert.equal(validRecoverySignature('cart-a', expires, sig, 1_800_000_000_000, 'test-secret'), true);
  assert.equal(validRecoverySignature('cart-b', expires, sig, 1_800_000_000_000, 'test-secret'), false);
  assert.equal(validRecoverySignature('cart-a', expires, sig, 1_800_050_001_000, 'test-secret'), false);
});
