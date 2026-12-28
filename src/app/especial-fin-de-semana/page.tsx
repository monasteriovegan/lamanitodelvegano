import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { CYBER_TAG } from '@/lib/catalog/cyber-pricing';
import { SiteShell } from '@/components/layout/SiteShell';
import { NewYearProductBanners } from '@/components/tienda/NewYearProductBanners';
import { loadDefaultCatalogCampaign } from '@/lib/catalog/catalog-data';
import { toPublicCatalogCampaign } from '@/lib/catalog/public-dto';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Especial Año Nuevo — La Manito del Vegano',
  description: 'Especial Año Nuevo con pedidos para entrega el 24 de diciembre de 08:00 a 14:00 y el 30 de diciembre de 18:00 a 21:00.',
  alternates: { canonical: '/especial-fin-de-semana' },
};

export default async function EspecialFinDeSemanaPage() {
  if (await loadDefaultCatalogCampaign(CYBER_TAG)) redirect('/cyber-day-chocolatoso-2026');
  const campaign = await loadDefaultCatalogCampaign('especial-fin-de-semana', 'web');
  if (!campaign) notFound();
  const dto = toPublicCatalogCampaign(campaign);

  return (
    <SiteShell>
      <main className="min-h-screen bg-[#030907] pb-16 pt-20">
        <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
          <div className="mx-auto max-w-3xl py-9 text-center">
            <span className="pill">🌿 {dto.badgeText || dto.name}</span>
            <h1 className="mt-4 font-display text-3xl font-extrabold text-white sm:text-5xl">Especial Año Nuevo</h1>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-white/65 sm:text-base">{dto.description || 'Cada producto tiene su propio banner y compra directa.'}</p>
          </div>
          <NewYearProductBanners products={dto.products} />
        </section>
      </main>
    </SiteShell>
  );
}
