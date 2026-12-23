import Link from 'next/link';
import { ONLINE_SALES_PAUSED } from '@/lib/catalog/online-sales';
import { SafeStorageImage } from '@/components/media/SafeStorageImage';
import { loadCurrentDefaultCatalogCampaign, loadDefaultCatalogCampaign } from '@/lib/catalog/catalog-data';
import { CYBER_TAG } from '@/lib/catalog/cyber-pricing';
import { resolveHomeHero } from '@/lib/catalog/home-hero';

export async function Hero() {
  if (ONLINE_SALES_PAUSED) return (
    <section className="bg-[#10281b] px-4 py-12 text-center sm:py-16">
      <div className="mx-auto max-w-2xl">
        <p className="mb-3 text-sm font-bold text-neon">La Manito del Vegano</p>
        <h1 className="font-display text-3xl font-extrabold text-white sm:text-5xl">Ventas en línea pausadas</h1>
        <p className="mx-auto mt-4 max-w-lg text-sm leading-6 text-white/80">Todos nuestros productos están sin stock por el momento. Gracias por acompañarnos.</p>
      </div>
    </section>
  );
  const cyber = await loadDefaultCatalogCampaign(CYBER_TAG);
  if (cyber) return (
    <section className="relative overflow-hidden bg-[#24170e] px-4 py-10 sm:py-16">
      <div className="mx-auto grid max-w-5xl items-center gap-8 md:grid-cols-2">
        <div className="text-center md:text-left">
          <span className="hpill mb-4">🍫 La Manito del Vegano · Makangru</span>
          <h1 className="font-display text-4xl font-extrabold leading-tight text-[#f3d59b] sm:text-6xl">CYBER DAY CHOCOLATOSO</h1>
          <p className="mt-5 text-base leading-7 text-white/85">Chocolatería artesanal, barras rellenas y dulces de cáñamo. Ofertas especiales y <strong>25% de descuento en el resto del catálogo.</strong></p>
          <p className="my-5 font-bold text-[#f3d59b]">📅 Entrega sábado 10 de octubre de 2026</p>
          <Link href="/cyber-day-chocolatoso-2026#offer-duo-barras-rellenas" className="btnw inline-block">Ver ofertas Cyber 🛒</Link>
        </div>
        <Link href="/cyber-day-chocolatoso-2026#offer-duo-barras-rellenas" className="mx-auto block w-full max-w-[420px] overflow-hidden rounded-2xl border border-[#c99942]/40">
          <SafeStorageImage src={cyber.bannerImage} alt="Cyber Chocolatoso: dos barras rellenas de 120 g por $17.900" className="h-auto w-full object-contain" loading="eager" fetchPriority="high" fallback={null} />
        </Link>
      </div>
    </section>
  );
  const campaign = await loadCurrentDefaultCatalogCampaign('web');
  const hero = resolveHomeHero(campaign);
  return (
    <section className="hero relative overflow-hidden text-center">
      {/* Glows animados de fondo */}
      <div className="hero-glow-1" />
      <div className="hero-glow-2" />
      <span className="pointer-events-none absolute text-[120px] opacity-[0.03] -bottom-[15px] -right-2 -rotate-[20deg] z-[1]">
        🌿
      </span>

      <div className="relative z-[2]">
        {hero.imageUrl && <SafeStorageImage
          src={hero.imageUrl}
          alt={hero.imageAlt}
          className="absolute inset-0 -z-10 h-full w-full object-cover opacity-45"
          loading="eager"
          fetchPriority="high"
          fallback={null}
        />}
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#102c1b]/70 via-[#102c1b]/80 to-[#06130c]" />
        <span className="hpill mb-3">{hero.badge}</span>

        <h1 className="font-display font-extrabold text-[clamp(28px,8vw,48px)] text-white leading-[1.1] mb-3">
          <span className="text-white">
            {hero.title}
            {hero.titleAccent && <> <em className="italic text-[#B7E4C7] not-italic [font-style:italic]">{hero.titleAccent}</em></>}
          </span>
        </h1>

        <p className="text-white/75 text-sm leading-relaxed max-w-[600px] mx-auto mb-6">
          {hero.description}
        </p>

        <div className="flex gap-[7px] justify-center flex-wrap mb-6">
          {['🌱 100% Vegano', '✋ Artesanal', '📅 Programa tus pedidos', '📱 Retiro o envío por app'].map((tag) => (
            <span
              key={tag}
              className="htag bg-white/15 text-white px-3 py-[5px] rounded-full text-[11px] border border-white/20 backdrop-blur-sm"
            >
              {tag}
            </span>
          ))}
        </div>

        <div className="hbtns">
          <Link
            href={hero.href}
            className="btnw"
          >
            {hero.cta}
          </Link>
          <Link
            href="/nosotros"
            className="btno"
          >
            Nuestra historia ↓
          </Link>
        </div>
      </div>
    </section>
  );
}
