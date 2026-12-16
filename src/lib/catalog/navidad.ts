import type { Producto } from '@/types/domain';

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
