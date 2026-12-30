import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const checkout = readFileSync('src/app/checkout/page.tsx', 'utf8');

test('Mercado Pago checkout always redirects to hosted Checkout Pro', () => {
  assert.match(checkout, /fetch\('\/api\/pagos\/mercadopago'/);
  assert.match(checkout, /window\.location\.href\s*=\s*pagoData\.init_point/);
  assert.match(checkout, /tarjeta de débito o crédito sin crear una cuenta/);
});

test('checkout no longer renders the embedded Mercado Pago card form', () => {
  assert.doesNotMatch(checkout, /cardPaymentBrick_container|bricks\(\)|mercadopago\/card/);
});

test('abandoned orders use the same hosted payment redirect', () => {
  assert.match(checkout, /Continuar a Mercado Pago · tarjeta o cuenta/);
  assert.match(checkout, /window\.location\.href\s*=\s*data\.init_point/);
});
