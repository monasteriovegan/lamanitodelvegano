import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isPublicCatalogProduct,
  TEMPORARILY_HIDDEN_PUBLIC_PRODUCT_SLUGS,
} from '../src/lib/catalog/public-visibility.ts';

test('public visibility hides seasonal products without deleting them', () => {
  assert.deepEqual(TEMPORARILY_HIDDEN_PUBLIC_PRODUCT_SLUGS, [
    'dulces-tipicos',
    'empanada-del-18',
    'articulo-especial-500',
    'articulo-especial-500-2',
    'barra-terremoto',
  ]);

  for (const slug of TEMPORARILY_HIDDEN_PUBLIC_PRODUCT_SLUGS) {
    assert.equal(isPublicCatalogProduct({ slug }), false);
  }
  for (const slug of [
    'casita-navidena-vegana',
    'caja-macarons-box-chocolatosa',
    'pack-navideno',
    'pan-de-pascua-navideno',
    'cola-de-mono-vegano',
    'box-chocolatosa',
    'promocion-24-bombones',
    'brigadeiros-trufas-surtidos',
    'explosion-supernova',
    'barra-dubai',
    'trio-chocolatero-navideno',
    'duo-chocolatero-navideno',
  ]) {
    assert.equal(isPublicCatalogProduct({ slug }), false);
  }
  assert.equal(isPublicCatalogProduct({ slug: 'protein-balls' }), true);
});
