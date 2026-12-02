import test from 'node:test';
import assert from 'node:assert/strict';

test('an expired campaign cannot remain as the home hero', async () => {
  const module = await import('../src/lib/catalog/home-hero.ts').catch(() => ({}));
  const resolveHomeHero = (module as { resolveHomeHero?: Function }).resolveHomeHero;
  assert.equal(typeof resolveHomeHero, 'function', 'home hero resolver is missing');

  const hero = resolveHomeHero!({
    tag: 'especial-fin-de-semana',
    name: 'Antojos veganos para el finde',
    description: 'Dulce y salado',
    bannerImage: '/campaigns/especial-fin-de-semana/antojos-veganos-finde.png',
    badgeText: 'Especial de fin de semana',
    startsAt: '2026-10-01T00:00:00-03:00',
    endsAt: '2026-10-10T23:59:59-03:00',
  }, new Date('2026-12-02T12:00:00-03:00'));

  assert.deepEqual(hero, {
    kind: 'catalog',
    badge: '🌿 Taller Plant Based',
    title: 'Comida vegana que',
    titleAccent: 'enamora',
    description: 'Elaboramos con amor y conciencia. Solo pedidos · Santiago y Pucón · Delivery a todo Santiago',
    imageUrl: null,
    imageAlt: 'La Manito del Vegano',
    href: '/#catalogo',
    cta: 'Ver productos 🛒',
  });
});

test('an active admin campaign supplies editable home hero content', async () => {
  const module = await import('../src/lib/catalog/home-hero.ts').catch(() => ({}));
  const resolveHomeHero = (module as { resolveHomeHero?: Function }).resolveHomeHero;
  assert.equal(typeof resolveHomeHero, 'function', 'home hero resolver is missing');

  const hero = resolveHomeHero!({
    tag: 'navidad-2026',
    name: 'Navidad vegana',
    description: 'Pedidos especiales para diciembre',
    bannerImage: 'https://example.com/navidad.png',
    badgeText: 'Edición limitada',
    startsAt: '2026-12-01T00:00:00-03:00',
    endsAt: '2026-12-24T23:59:59-03:00',
  }, new Date('2026-12-02T12:00:00-03:00'));

  assert.deepEqual(hero, {
    kind: 'campaign',
    badge: 'Edición limitada',
    title: 'Navidad vegana',
    titleAccent: null,
    description: 'Pedidos especiales para diciembre',
    imageUrl: 'https://example.com/navidad.png',
    imageAlt: 'Navidad vegana',
    href: '/#catalogo',
    cta: 'Ver productos 🛒',
  });
});
