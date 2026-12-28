import { CHRISTMAS_OFFERS } from './christmas-specials.ts';
import { NAVIDAD_PRODUCT_SLUGS } from './navidad.ts';

/**
 * Productos que se mantienen en el catálogo maestro, pero se ocultan
 * temporalmente del escaparate público. Para reactivarlos basta con quitarlos
 * de esta lista.
 */
export const TEMPORARILY_HIDDEN_PUBLIC_PRODUCT_SLUGS = [
  'dulces-tipicos',
  'empanada-del-18',
  'articulo-especial-500',
  'articulo-especial-500-2',
  'barra-terremoto',
] as const;

const hiddenSlugs = new Set<string>([
  ...TEMPORARILY_HIDDEN_PUBLIC_PRODUCT_SLUGS,
  ...NAVIDAD_PRODUCT_SLUGS,
  ...CHRISTMAS_OFFERS.map((offer) => offer.slug),
]);

export function isPublicCatalogProduct(product: { slug?: unknown; nombre?: unknown }) {
  const slug = String(product.slug ?? '').trim().toLowerCase();
  return !hiddenSlugs.has(slug);
}
