import { seasonIsInWindow } from './seasonal-catalog.ts';

export type HomeHeroCampaign = {
  tag: string;
  name: string;
  description: string | null;
  bannerImage: string | null;
  badgeText: string | null;
  startsAt: string | null;
  endsAt: string | null;
};

export type HomeHeroView = {
  kind: 'campaign' | 'catalog';
  badge: string;
  title: string;
  description: string;
  imageUrl: string | null;
  imageAlt: string;
  href: string;
  cta: string;
};

const CATALOG_HERO: HomeHeroView = {
  kind: 'catalog',
  badge: '🌿 La Manito del Vegano',
  title: 'COMIDA VEGANA ARTESANAL',
  description: 'Productos veganos hechos con dedicación. Revisa el catálogo y programa tu pedido.',
  imageUrl: null,
  imageAlt: 'La Manito del Vegano',
  href: '/#catalogo',
  cta: 'Ver catálogo 🛒',
};

export function resolveHomeHero(
  campaign: HomeHeroCampaign | null,
  now: Date = new Date(),
): HomeHeroView {
  if (!campaign || !seasonIsInWindow(campaign.startsAt, campaign.endsAt, now)) {
    return { ...CATALOG_HERO };
  }

  return {
    kind: 'campaign',
    badge: campaign.badgeText || campaign.name,
    title: campaign.name,
    description: campaign.description || 'Revisa los productos disponibles en esta temporada.',
    imageUrl: campaign.bannerImage,
    imageAlt: campaign.name,
    href: '/#catalogo',
    cta: 'Ver productos 🛒',
  };
}
