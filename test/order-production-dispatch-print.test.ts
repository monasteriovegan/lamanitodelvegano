import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOrderPrintDocument, toPrintOrder } from '../src/lib/orders/order-print.ts';

test('production and dispatch print operational details without monetary amounts', () => {
  const order = toPrintOrder({
    id: 124, order_number: 'MAN-124', customer_name: 'Jaime', instagram_username: '@jotaroseel',
    customer_phone: '123', shipping_address: { direccion: 'Calle 1', comuna: 'Santiago' },
    total: 29800, items: [{ nombre: 'Pan <artesanal>', qty: 2, precio: 14900, formato: 'Caja' }],
  });
  for (const kind of ['production', 'dispatch'] as const) {
    const html = buildOrderPrintDocument([order], kind);
    assert.match(html, /2 × Pan &lt;artesanal&gt;/);
    assert.doesNotMatch(html, /29800|14900/);
  }
  const dispatch = buildOrderPrintDocument([order], 'dispatch');
  assert.match(dispatch, /@jotaroseel/);
  assert.match(dispatch, /Calle 1, Santiago/);
  const production = buildOrderPrintDocument([order, order], 'production');
  assert.match(production, /4 × Pan &lt;artesanal&gt;/);
});
