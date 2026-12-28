import Link from 'next/link';
import { SafeStorageImage } from '@/components/media/SafeStorageImage';
import type { PublicCatalogCampaign } from '@/lib/catalog/public-dto';

export function NewYearProductBanners({ products }: {
  products: PublicCatalogCampaign['products'];
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {products.map((product) => {
        const image = product.campaignImageUrl || product.imageUrl;
        const price = product.variants[0]?.price;
        return (
          <Link
            key={product.id}
            href={`/productos/${product.slug}`}
            className="group overflow-hidden rounded-xl border border-[#cfaa60]/40 bg-[#0c1d13] text-white transition hover:-translate-y-1 hover:border-[#f4d58d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f4d58d]"
          >
            <div className="relative aspect-[3/4] overflow-hidden bg-[#dceec4]">
              <SafeStorageImage
                src={image}
                alt={product.campaignAltText || product.name}
                className="absolute inset-0 h-full w-full object-contain p-0.5 transition duration-300 group-hover:opacity-95"
                loading="eager"
                fallback={<div className="flex h-full items-center justify-center bg-[#183a29] px-4 text-center text-sm font-extrabold sm:text-base">{product.name}</div>}
              />
            </div>
            <div className="flex flex-col gap-2 p-3">
              <div>
                <p className="text-sm font-bold leading-tight">{product.campaignName || product.name}</p>
                {price != null && <p className="mt-1 text-base font-extrabold text-[#f4d58d]">${price.toLocaleString('es-CL')}</p>}
              </div>
              <span className="rounded-lg bg-[#f4d58d] px-2 py-2 text-center text-xs font-bold text-[#11281a]">Comprar →</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
