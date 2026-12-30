import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(path, 'utf8');

test('checkout passes the selected variant to an atomic variant stock function', () => {
  const migration = read('supabase/migrations/20261230210000_checkout_variant_stock_atomic.sql');
  const repository = read('src/lib/repositories/orders-repository.ts');
  assert.match(repository, /rpc\('checkout_create_order_v3'/);
  assert.match(migration, /checkout_create_order_v3/);
  assert.match(migration, /item ->> 'variantId'/);
  assert.match(migration, /descontar_stock_variant_v1\(product_id,[\s\S]*item_quantity\)/);
  assert.match(migration, /from public\.product_variants v[\s\S]*for update of v/);
  assert.match(migration, /update public\.product_variants set stock=stock-p_cantidad/);
  assert.match(migration, /insufficient_variant_stock/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /grant execute on function public\.checkout_create_order_v3[\s\S]*to service_role/i);
  assert.match(migration, /end\n\$function\$;\n\nrevoke all on function public\.checkout_create_order_v3/i);
  assert.doesNotMatch(migration, /grant execute on function public\.checkout_create_order_v3[^;]*to anon/i);
});

test('legacy products without a selected variant still use product-level stock', () => {
  const migration = read('supabase/migrations/20261230210000_checkout_variant_stock_atomic.sql');
  assert.match(migration, /if p_variant_id is null then return public\.descontar_stock_v2\(p_producto_id,p_cantidad\)/);
});

test('stock races return an availability message instead of a connection error', () => {
  const route = read('src/app/api/checkout/route.ts');
  assert.match(route, /insufficient_\(\?:variant_\)\?stock/);
  assert.match(route, /Ese producto se acaba de agotar/);
  assert.match(route, /status: 409/);
});

test('web checkout allows only Pudahuel pickup or app delivery', () => {
  const page = read('src/app/checkout/page.tsx');
  const route = read('src/app/api/checkout/route.ts');
  assert.match(page, /Retiro en taller — Pudahuel — Gratis/);
  assert.match(page, /Envío por aplicación — a coordinar/);
  assert.doesNotMatch(page, /Despacho propio — tarifa por zona/);
  assert.match(route, /body\.fulfillmentMethod !== 'pickup' && body\.fulfillmentMethod !== 'app_delivery'/);
  assert.match(route, /retiro en taller en Pudahuel o envío por aplicación/);
});

test('canonical product detail shows Sin stock and blocks adding an empty variant', () => {
  const panel = read('src/components/tienda/ProductPurchasePanel.tsx');
  const catalog = read('src/lib/data/catalogo.ts');
  assert.match(catalog, /managesStock: v\.managesStock, stock: v\.stock/);
  assert.match(panel, /const hasStock = !activeVariant\.managesStock \|\| \(activeVariant\.stock \?\? 0\) >= quantity/);
  assert.match(panel, /actionState\.disabled \|\| !hasStock/);
  assert.match(panel, /hasStock \? actionState\.label : 'Sin stock'/);
});
