import type { Producto } from '@/types/domain';

export const NAVIDAD_BOMBONES_15_IMAGE = '/campaigns/navidad-2026/bombones-15-navidad.png';

// Orden de presentación de la campaña. Los productos nuevos quedan primero
// tanto en la portada como en la cuadrícula general del catálogo.
export const NAVIDAD_PRODUCT_SLUGS = [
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
] as const;

const NAVIDAD_RANK = new Map<string, number>(NAVIDAD_PRODUCT_SLUGS.map((slug, index) => [slug, index]));

export function sortProductsForNavidad(products: Producto[]) {
  return [...products].sort((a, b) => {
    const aRank = NAVIDAD_RANK.get(a.slug);
    const bRank = NAVIDAD_RANK.get(b.slug);
    if (aRank !== undefined && bRank !== undefined) return aRank - bRank;
    if (aRank !== undefined) return -1;
    if (bRank !== undefined) return 1;
    return 0;
  });
}

export function getNavidadProducts(products: Producto[]) {
  return sortProductsForNavidad(products.filter((product) => NAVIDAD_RANK.has(product.slug)));
}

/**
 * Selección específica de la portada navideña. Brigadeiros permanece vendible
 * en el catálogo general, pero no ocupa el espacio de la caja de 15 bombones
 * en el escaparate principal.
 */
export function getNavidadCoverProducts(products: Producto[]) {
  return getNavidadProducts(products)
    .filter((product) => product.slug !== 'brigadeiros-trufas-surtidos')
    .map((product) => product.slug === 'promocion-24-bombones'
      ? {
          ...product,
          nombre: 'Caja de 15 Bombones',
          imagen_url: NAVIDAD_BOMBONES_15_IMAGE,
        }
      : product);
}
