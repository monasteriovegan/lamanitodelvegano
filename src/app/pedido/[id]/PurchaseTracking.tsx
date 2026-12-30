'use client';

import { useEffect } from 'react';
import { trackPurchase } from '@/lib/analytics/client';
import { useCart } from '@/lib/cart/CartContext';

type PurchaseItem = {
  sku?: string;
  variantSku?: string;
  variant_sku?: string;
  productoId?: string;
  producto_id?: string;
  nombre?: string;
  name?: string;
  precio?: number;
  qty?: number;
};

export function PurchaseTracking({ pedidoId, total, items }: { pedidoId: string; total: number; items: PurchaseItem[] }) {
  const { items: currentCart, clearCart } = useCart();
  useEffect(() => {
    // This component is rendered only after the server has verified payment.
    // Do not clear a new cart that the buyer has started in the meantime.
    try {
      const pending = JSON.parse(sessionStorage.getItem('lmv_pending_checkout') || 'null');
      if (String(pending?.pedidoId) === pedidoId && currentCart.length) {
        const saved = JSON.parse(pending.fingerprint || '{}').items;
        const shape = currentCart.map(i => ({ productoId: i.productoId, variantId: i.variantId || null, qty: i.qty,
          formato: i.formato || null, variedad: i.variedad || null,
          selections: i.selections?.map(({ optionValueId, quantity }) => ({ optionValueId, quantity })) || [] }));
        if (JSON.stringify(saved) === JSON.stringify(shape)) clearCart();
        sessionStorage.removeItem('lmv_pending_checkout');
      }
    } catch { /* Never affect the paid confirmation if storage is unavailable. */ }
  }, [pedidoId, currentCart, clearCart]);
  useEffect(() => {
    const clave = `purchase-trackeado-${pedidoId}`;
    if (typeof window === 'undefined' || sessionStorage.getItem(clave)) return;

    trackPurchase(pedidoId, {
      value: total,
      items: items.map((item, index) => ({
        id: item.sku || item.variantSku || item.variant_sku || item.productoId || item.producto_id || `${pedidoId}_${index}`,
        name: item.nombre || item.name || 'Producto',
        price: item.precio,
        quantity: item.qty,
      })),
    });

    sessionStorage.setItem(clave, '1');
  }, [items, pedidoId, total]);

  return null;
}
