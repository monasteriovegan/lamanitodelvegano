import Link from 'next/link';
import { SafeStorageImage } from '@/components/media/SafeStorageImage';
import type { PublicCatalogCampaign } from '@/lib/catalog/public-dto';

export function NewYearProductBanners({ products }: {
  products: PublicCatalogCampaign['products'];
}) {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      {products.map((product) => {
        const image = product.campaignImageUrl || product.imageUrl;
        const price = product.variants[0]?.price;
        return (
          <Link
            key={product.id}
            href={`/productos/${product.slug}`}
            className="group overflow-hidden rounded-[2rem] border border-[#b7e4c7]/25 bg-[#10241a] text-white shadow-[0_18px_70px_rgba(0,0,0,0.3)] transition hover:-translate-y-1 hover:border-[#b7e4c7]/75 focus:outline-none focus:ring-2 focus:ring-[#b7e4c7]"
          >
            <div className="overflow-hidden bg-[#dceec4]">
              <SafeStorageImage
                src={image}
                alt={product.campaignAltText || product.name}
                className="h-auto w-full object-contain transition duration-300 group-hover:scale-[1.015]"
                loading="lazy"
                fallback={<div className="flex aspect-[4/5] items-center justify-center bg-[#183a29] px-6 text-center text-xl font-extrabold">{product.name}</div>}
              />
            </div>
            <div className="flex items-center justify-between gap-4 p-4 sm:p-5">
              <div>
                <p className="font-display text-lg font-extrabold leading-tight sm:text-xl">{product.campaignName || product.name}</p>
                {price != null && <p className="mt-1 text-base font-extrabold text-[#b7e4c7]">${price.toLocaleString('es-CL')}</p>}
              </div>
              <span className="shrink-0 rounded-full bg-[#b7e4c7] px-4 py-2 text-xs font-extrabold text-[#10241a]">Comprar →</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
