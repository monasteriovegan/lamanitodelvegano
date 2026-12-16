import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isPublicCatalogProduct,
  TEMPORARILY_HIDDEN_PUBLIC_PRODUCT_SLUGS,
} from '../src/lib/catalog/public-visibility.ts';

test('temporary Christmas cleanup hides the requested products without deleting them', () => {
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
  assert.equal(isPublicCatalogProduct({ slug: 'protein-balls' }), true);
});
