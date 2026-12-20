// Isolated 2026 Christmas offer rules; no effect on other products.
export const CHRISTMAS_CUTOFF = '2026-12-23T19:00:00Z'; // 16:00 America/Santiago
export const CHRISTMAS_OFFERS = [
  { slug: 'trio-chocolatero-navideno', sku: 'LMV-NAV26-TRIO', id: 'a210efb8-af21-4eb0-a7e9-864517897928', dates: ['2026-12-23','2026-12-24'], includedShipping: true },
  { slug: 'duo-chocolatero-navideno', sku: 'LMV-NAV26-DUO', id: '5997c1d5-fca8-4ffe-8b52-a1c75d11c190', dates: ['2026-12-23','2026-12-24'], includedShipping: true },
  { slug: 'seitan-relleno-espinaca', sku: 'LMV-NAV26-SEITAN-ESP', id: '826a8ef3-6940-4f40-8265-e9d9e79255d3', dates: ['2026-12-24'], includedShipping: false },
  { slug: 'seitan-relleno-mediterraneo', sku: 'LMV-NAV26-SEITAN-MED', id: '817ab7cd-15bd-4aa5-8f1a-392d03c1efeb', dates: ['2026-12-24'], includedShipping: false },
] as const;
const FREE_ZONES = new Set([
 '9a7aeb02-ada4-4005-9e74-8a3ce5ab4940', '88ff9c08-e731-40d8-be64-e428f11fed72',
 '007defcc-b0d0-4cf4-826a-326ad0139ed1', 'c85a2299-dde2-4e18-b69a-685119e27042',
 'ac59f963-ea93-4045-a11a-40356aaa57cb', '4136877f-19cf-4588-ba56-c6ab0c9fd42b',
 '527666c0-c878-44cf-a26b-732a3382a07b',
]);
export function christmasOffer(value: unknown) {
  return CHRISTMAS_OFFERS.find((offer) => offer.slug === value || offer.sku === value || offer.id === value);
}
export function christmasOrdersOpen(now = new Date()) {
  return now.getTime() < Date.parse(CHRISTMAS_CUTOFF);
}
export function christmasProductAvailable(value: unknown, now = new Date()) {
  return !christmasOffer(value) || christmasOrdersOpen(now);
}
export function christmasDeliveryDates(base: string[], products: readonly unknown[], now = new Date()) {
  const offers = products.map(christmasOffer).filter((offer) => offer !== undefined);
  if (!offers.length) return base;
  if (!christmasOrdersOpen(now)) return [];
  return base.filter((date) => offers.every((offer) => (offer.dates as readonly string[]).includes(date)));
}
export function christmasShippingIncluded(products: readonly unknown[], zoneId: unknown) {
  return typeof zoneId === 'string' && FREE_ZONES.has(zoneId) && products.some((product) => christmasOffer(product)?.includedShipping);
}

 // The three advertised add-on formats only; base catalogue prices stay unchanged.
export const CHRISTMAS_ADDON_SKUS = ['LMV-ALF-HEMP-04','LMV-TRUFA-09','LMV-PBALL-09'] as const;
export function christmasAddonSku(sku: unknown) {
  return typeof sku === 'string' && (CHRISTMAS_ADDON_SKUS as readonly string[]).includes(sku);
}
export function christmasAddonPrice(price: number) {
  return Math.round(price * 0.8);
}
type ChristmasCartLine = { productoId: string; precio: number; qty: number; variantSku?: string | null; sku?: string | null };
export function christmasAddonEligible(items: readonly ChristmasCartLine[], now = new Date()) {
  return christmasOrdersOpen(now) && items.some(item => item.qty > 0 && Boolean(christmasOffer(item.productoId)));
}
export function christmasCartUnitPrice(item: ChristmasCartLine, eligible: boolean) {
  return eligible && christmasAddonSku(item.variantSku || item.sku) ? christmasAddonPrice(item.precio) : item.precio;
}
export function christmasCartSavings(items: readonly ChristmasCartLine[], now = new Date()) {
  const eligible = christmasAddonEligible(items, now);
  return items.reduce((sum, item) => sum + (item.precio - christmasCartUnitPrice(item, eligible)) * item.qty, 0);
}
