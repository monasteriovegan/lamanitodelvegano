import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildOrderPrintDocument, toPrintOrder } from '../src/lib/orders/order-print.ts';

test('combined sheet includes both sections, a cut line and no prices', () => {
  const order = toPrintOrder({ id: 42, customer_name: 'Ana', customer_phone: '123',
    fulfillment_method: 'app_delivery', shipping_address: { direccion: 'Calle 1' },
    total: 45900, items: [{ nombre: 'Bombones', qty: 2, precio: 22950 }] });
  const html = buildOrderPrintDocument([order], 'combined');
  for (const label of ['PRODUCCIÓN', 'DESPACHO / RETIRO', 'Recortar', 'Envío por aplicación', 'Calle 1', '2 × Bombones', 'firma']) {
    assert.ok(html.includes(label), label);
  }
  assert.doesNotMatch(html, /45900|22950/);
  assert.match(html, /@page\{size:A4/);
});

test('checkout restricts fulfillment and excludes store shipping fees', () => {
  const route = readFileSync('src/app/api/checkout/route.ts', 'utf8');
  const page = readFileSync('src/app/checkout/page.tsx', 'utf8');
  assert.match(route, /body\.fulfillmentMethod !== 'pickup' && body\.fulfillmentMethod !== 'app_delivery'/);
  assert.match(route, /calcularPedido\(\{ \.\.\.body, zonaId: null \}/);
  assert.match(route, /fulfillment_method: fulfillmentMethod/);
  assert.match(page, /value: 'app_delivery'/);
  assert.doesNotMatch(page, /value: 'delivery'/);
});
