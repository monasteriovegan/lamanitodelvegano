import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDeliveryCommand } from '../src/lib/orders/delivery-command.ts';

test('accepts explicit delivery commands', () => {
  assert.equal(parseDeliveryCommand('Entregado #129'), 129);
  assert.equal(parseDeliveryCommand(' entregado #MAN-126 ✅ '), 126);
});
test('rejects ambiguous and non-delivery messages', () => {
  for (const value of ['129', 'No entregado #129', 'Entregado #129 y #130', 'Entregado #0', '', null]) {
    assert.equal(parseDeliveryCommand(value), null);
  }
});
