import Link from 'next/link';
import { ONLINE_SALES_PAUSED } from '@/lib/catalog/online-sales';
import type { ReactNode } from 'react';
import type { Producto } from '@/types/domain';
import { CHRISTMAS_OFFERS, christmasOrdersOpen } from '@/lib/catalog/christmas-specials';
import { SafeStorageImage } from '@/components/media/SafeStorageImage';

export function ChristmasHero({ productos, fallback }: { productos: Producto[]; fallback: ReactNode }) {
  const offers = CHRISTMAS_OFFERS.flatMap((offer) => {
    const product = productos.find((item) => item.slug === offer.slug);
    return product ? [{ offer, product }] : [];
  });
  if (ONLINE_SALES_PAUSED || !christmasOrdersOpen() || offers.length !== CHRISTMAS_OFFERS.length) return <>{fallback}</>;
  return (
    <section className="relative overflow-hidden bg-[#11281a] px-4 pt-8 pb-8 sm:pt-12 sm:pb-12">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 text-center">
          <h1 className="font-display text-3xl font-extrabold text-[#f4d58d] sm:text-5xl">Especial Navidad</h1>
          <p className="mt-2 text-sm text-white/90 sm:text-base">Regalos artesanales y cena vegana. Reserva hasta el 23 de diciembre a las 16:00.</p>
          <p className="mt-1 text-xs text-[#f4d58d]">Entregas 23 y 24 de diciembre · Seitán solo el 24, de 08:00 a 14:00.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {offers.map(({ offer, product }) => (
            <Link key={offer.slug} href={`/productos/${offer.slug}`} className="group overflow-hidden rounded-xl border border-[#cfaa60]/40 bg-[#0c1d13] text-white transition hover:border-[#f4d58d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f4d58d]">
              <SafeStorageImage src={product.imagen_url} alt={product.nombre} className="aspect-[3/4] w-full object-contain group-hover:opacity-95" loading="eager" fallback={null} />
              <div className="flex flex-col gap-2 p-3">
                <p className="text-sm font-bold leading-tight">{product.nombre}</p>
                <p className="text-base font-extrabold text-[#f4d58d]">${product.precio.toLocaleString('es-CL')}</p>
                <span className="rounded-lg bg-[#f4d58d] px-2 py-2 text-center text-xs font-bold text-[#11281a]">Reservar ahora</span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
