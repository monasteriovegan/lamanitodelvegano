import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { BusinessRepository } from '@/lib/repositories/business-repository';
import { CHECKOUT_STAGES, recordCheckoutStage, type CheckoutStageOutcome } from '@/lib/checkout/tracing';

export const dynamic = 'force-dynamic';

const PUBLIC_CHECKOUT_STAGES: ReadonlySet<string> = new Set([
  'checkout_viewed',
  'availability_loaded',
  'availability_failed',
  'cart_saved',
  'checkout_submitted',
]);

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const stage = String(body?.stage || '') as typeof CHECKOUT_STAGES[number];
  const sessionId = String(body?.sessionId || '').trim();
  const eventId = String(body?.eventId || '').trim();
  if (!CHECKOUT_STAGES.includes(stage) || !PUBLIC_CHECKOUT_STAGES.has(stage) || !sessionId || !eventId) {
    return NextResponse.json({ error: 'invalid_checkout_stage' }, { status: 400 });
  }
  if (body?.orderId || body?.cartId || body?.customerId || !/^[a-zA-Z0-9_.:-]{8,180}$/.test(eventId)) {
    return NextResponse.json({ error: 'checkout_stage_identity_not_client_writable' }, { status: 400 });
  }

  const db = createSupabaseServiceClient();
  const business = await new BusinessRepository(db).requireDefault();
  const persisted = await recordCheckoutStage(db, {
    businessUnitId: business.id,
    stage,
    outcome: String(body?.outcome || 'ok') as CheckoutStageOutcome,
    eventId,
    sessionId,
    cartId: null,
    orderId: null,
    metadata: typeof body?.metadata === 'object' && body.metadata ? body.metadata : {},
  });
  return NextResponse.json({ ok: true, persisted });
}
