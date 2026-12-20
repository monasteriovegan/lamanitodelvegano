import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { BusinessRepository } from '@/lib/repositories/business-repository';
import { CatalogRepository } from '@/lib/catalog/catalog-repository';
import { christmasProductAvailable } from '@/lib/catalog/christmas-specials';
import { buildMetaFeedItem, serializeMetaCatalogCsv } from '@/lib/meta/catalog-feed';

export const dynamic = 'force-dynamic';
export async function GET() {
  const db = createSupabaseServiceClient();
  const business = await new BusinessRepository(db).requireDefault();
  const products = await new CatalogRepository(db).listActive(business.id);
  const items = products.filter((product) => christmasProductAvailable(product.slug) && !/prueba/i.test(product.slug))
    .flatMap((product) => product.variants
      .filter((variant) => variant.active && Boolean(variant.imageUrl || product.imageUrl) && Boolean(variant.sku) && variant.price > 0)
      .map((variant) => buildMetaFeedItem({
        product: { slug: product.slug, name: product.name, description: product.description, imageUrl: variant.imageUrl || product.imageUrl || null },
        variant,
      })));
  const ids = new Set(items.map((item) => item.id));
  if (!items.length || ids.size !== items.length) return new Response('catalog_feed_not_ready', { status: 503 });
  return new Response(serializeMetaCatalogCsv(items), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
}
