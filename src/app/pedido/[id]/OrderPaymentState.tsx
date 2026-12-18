'use client';

import { useEffect } from 'react';
import { useCart } from '@/lib/cart/CartContext';

export function ClearCartOnPaid({ pedidoId }: { pedidoId: string }) {
  const { clearCart } = useCart();
  useEffect(() => {
    clearCart();
    sessionStorage.removeItem('lmv_pending_checkout');
  }, [clearCart]);
  return null;
}

export function PaymentReturnStage({ pedidoId, status }: { pedidoId: string; status?: string }) {
  useEffect(() => {
    const normalized = String(status || 'pending').toLowerCase();
    const stage = normalized === 'cancelled' || normalized === 'cancel'
      ? 'payment_cancelled'
      : normalized === 'failure' || normalized === 'failed'
        ? 'payment_rejected'
        : normalized === 'success'
          ? 'payment_returned'
          : 'payment_pending';
    void fetch('/api/checkout/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stage,
        outcome: stage === 'payment_cancelled' ? 'cancelled' : stage === 'payment_rejected' ? 'rejected' : 'pending',
        sessionId: `order:${pedidoId}`,
        eventId: `return:${pedidoId}:${stage}`,
        orderId: pedidoId,
        metadata: { return_status: normalized },
      }),
      keepalive: true,
    }).catch(() => undefined);
  }, [pedidoId, status]);
  return null;
}
