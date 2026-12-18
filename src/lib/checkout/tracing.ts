import type { SupabaseClient } from '@supabase/supabase-js';

export const CHECKOUT_STAGES = [
  'checkout_viewed',
  'availability_loaded',
  'availability_failed',
  'cart_saved',
  'checkout_submitted',
  'order_created',
  'order_resumed',
  'payment_link_created',
  'payment_link_failed',
  'payment_returned',
  'payment_pending',
  'payment_rejected',
  'payment_cancelled',
  'payment_confirmed',
] as const;

export type CheckoutStage = typeof CHECKOUT_STAGES[number];
export type CheckoutStageOutcome = 'ok' | 'failed' | 'pending' | 'cancelled' | 'rejected';

function safeMetadata(metadata: Record<string, unknown> | undefined) {
  if (!metadata) return {};
  return Object.fromEntries(Object.entries(metadata).slice(0, 20).map(([key, value]) => {
    const safeKey = key.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 64);
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return [safeKey, typeof value === 'string' ? value.slice(0, 300) : value];
    }
    return [safeKey, String(value).slice(0, 300)];
  }));
}

export async function recordCheckoutStage(
  db: SupabaseClient,
  input: {
    businessUnitId: string;
    stage: CheckoutStage;
    outcome?: CheckoutStageOutcome;
    eventId: string;
    sessionId?: string | null;
    cartId?: string | null;
    orderId?: number | null;
    customerId?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  const { error } = await db.from('checkout_stage_events').upsert({
    event_id: input.eventId.slice(0, 180),
    business_unit_id: input.businessUnitId,
    customer_id: input.customerId || null,
    cart_id: input.cartId || null,
    order_id: input.orderId || null,
    session_id: input.sessionId ? input.sessionId.slice(0, 120) : null,
    stage: input.stage,
    outcome: input.outcome || 'ok',
    metadata: safeMetadata(input.metadata),
  }, { onConflict: 'business_unit_id,event_id', ignoreDuplicates: true });

  // Preview can be built before the SQL migration is applied. Tracing must
  // never block a checkout, so report the gap while preserving the purchase.
  if (error) {
    console.error('checkout_stage_record_failed', {
      stage: input.stage,
      eventId: input.eventId,
      reason: error.message,
    });
    return false;
  }
  return true;
}
