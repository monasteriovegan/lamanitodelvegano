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
  titleAccent: string | null;
  description: string;
  imageUrl: string | null;
  imageAlt: string;
  href: string;
  cta: string;
};

const CATALOG_HERO: HomeHeroView = {
  kind: 'catalog',
  badge: '🌿 Taller Plant Based',
  title: 'Comida vegana que',
  titleAccent: 'enamora',
  description: 'Elaboramos con amor y conciencia. Solo pedidos · Santiago y Pucón · Retiro o envío por aplicación',
  imageUrl: null,
  imageAlt: 'La Manito del Vegano',
  href: '/#catalogo',
  cta: 'Ver productos 🛒',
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
    titleAccent: null,
    description: campaign.description || 'Revisa los productos disponibles en esta temporada.',
    imageUrl: campaign.bannerImage,
    imageAlt: campaign.name,
    href: '/#catalogo',
    cta: 'Ver productos 🛒',
  };
}
