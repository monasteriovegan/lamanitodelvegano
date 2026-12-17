import assert from 'node:assert/strict';
import test from 'node:test';
import {
  trackAddToCart,
  trackInitiateCheckout,
  trackPageView,
  trackPurchase,
  trackViewContent,
} from '../src/lib/analytics/client.ts';

test('controlled analytics harness emits the five audited events without network/vendor calls', () => {
  const previousWindow = (globalThis as any).window;
  const previousDocument = (globalThis as any).document;
  const previousFetch = globalThis.fetch;
  const metaEvents: any[] = [];
  const firstPartyRequests: any[] = [];
  const storage = new Map<string, string>();

  (globalThis as any).window = {
    location: { href: 'https://lamanitodelvegano.cl/productos/prueba', pathname: '/productos/prueba', search: '' },
    fbq: (...args: any[]) => metaEvents.push(args),
    gtag: () => undefined,
    __lmvAnalytics: { initialPageViewSent: true },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) || null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  };
  (globalThis as any).document = { title: 'Prueba controlada' };
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    firstPartyRequests.push(JSON.parse(String(init.body)));
    return new Response('{}', { status: 202 });
  }) as typeof fetch;

  try {
    trackPageView();
    trackViewContent({ id: 'sku-test', name: 'Producto de prueba', price: 1000 });
    trackAddToCart({ items: [{ id: 'sku-test', name: 'Producto de prueba', price: 1000, quantity: 1 }], value: 1000 });
    trackInitiateCheckout({ items: [{ id: 'sku-test', name: 'Producto de prueba', price: 1000, quantity: 1 }], value: 1000 });
    trackPurchase('controlled-order-1', { items: [{ id: 'sku-test', name: 'Producto de prueba', price: 1000, quantity: 1 }], value: 1000 });

    assert.deepEqual(metaEvents.map((entry) => entry[1]), [
      'PageView',
      'ViewContent',
      'AddToCart',
      'InitiateCheckout',
      'Purchase',
    ]);
    assert.equal(metaEvents[4][3].eventID, 'purchase_controlled-order-1');
    assert.equal(firstPartyRequests.length, 4);
    assert.equal(firstPartyRequests.at(-1).event_name, 'InitiateCheckout');
  } finally {
    (globalThis as any).window = previousWindow;
    (globalThis as any).document = previousDocument;
    globalThis.fetch = previousFetch;
  }
});
