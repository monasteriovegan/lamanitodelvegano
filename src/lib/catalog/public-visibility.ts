/**
 * Productos que se mantienen en el catálogo maestro, pero se ocultan
 * temporalmente del escaparate público mientras se prepara la temporada de
 * Navidad. Para reactivarlos basta con quitarlos de esta lista.
 */
export const TEMPORARILY_HIDDEN_PUBLIC_PRODUCT_SLUGS = [
  'dulces-tipicos',
  'empanada-del-18',
  'articulo-especial-500',
  'articulo-especial-500-2',
  'barra-terremoto',
  'postres-en-frascos',
] as const;

const hiddenSlugs = new Set<string>(TEMPORARILY_HIDDEN_PUBLIC_PRODUCT_SLUGS);

export function isPublicCatalogProduct(product: { slug?: unknown; nombre?: unknown }) {
  const slug = String(product.slug ?? '').trim().toLowerCase();
  return !hiddenSlugs.has(slug);
}
