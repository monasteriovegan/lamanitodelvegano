import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/supabase/require-role';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { resolveMetaPixelId } from '@/lib/meta/effective-config';

export async function GET() {
  await requireRole(['admin']);

  const token = process.env.META_CONVERSIONS_API_ACCESS_TOKEN?.trim();
  const db = createSupabaseServiceClient();
  const { data: config } = await db
    .from('integraciones_secretas')
    .select('meta_pixel_id')
    .eq('id', 'global')
    .maybeSingle();
  const datasetId = resolveMetaPixelId(config?.meta_pixel_id);

  if (!token || !datasetId) {
    return NextResponse.json({
      configured: Boolean(token),
      datasetId: datasetId || null,
      authorized: false,
      reason: !token ? 'token_not_configured' : 'dataset_not_configured',
    });
  }

  const version = process.env.META_GRAPH_VERSION || 'v26.0';
  const { data: latestDelivery } = await db
    .from('conversion_events')
    .select('event_id,event_name,status,provider_results,created_at,processed_at')
    .eq('event_name', 'Purchase')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  try {
    // Identity check only: this never creates a Meta event or purchase.
    const response = await fetch(`https://graph.facebook.com/${version}/${datasetId}?fields=id,name`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const body = await response.json().catch(() => ({})) as {
      id?: string;
      name?: string;
      error?: { code?: number; error_subcode?: number; type?: string; message?: string; fbtrace_id?: string };
    };
    const authRejected = response.status === 401 || response.status === 403 || body.error?.code === 190;
    const identityProbe = body.error?.code === 100 && body.error?.type === 'OAuthException'
      ? 'read_probe_not_authoritative'
      : response.ok && body.id === datasetId && !authRejected
        ? 'verified'
        : authRejected
          ? 'rejected'
          : 'failed';
    const providerResult = latestDelivery?.provider_results && typeof latestDelivery.provider_results === 'object'
      ? (latestDelivery.provider_results as { meta_capi?: Record<string, unknown> }).meta_capi || {}
      : {};

    return NextResponse.json({
      configured: true,
      datasetId,
      // A CAPI write token commonly cannot read the dataset node. A GET #100
      // therefore cannot be treated as proof that POST /events is unauthorized.
      authorized: identityProbe === 'read_probe_not_authoritative' ? null : identityProbe === 'verified',
      writeAuthorization: latestDelivery ? (latestDelivery.status === 'sent' ? 'observed' : 'last_event_failed_or_pending') : 'not_observed',
      identityProbe,
      graphVersion: version,
      metaStatus: response.status,
      returnedDatasetId: body.id || null,
      returnedDatasetName: body.name || null,
      metaErrorCode: body.error?.code || null,
      metaErrorSubcode: body.error?.error_subcode || null,
      metaErrorType: body.error?.type || null,
      metaErrorMessage: body.error?.message || null,
      fbtraceId: body.error?.fbtrace_id || null,
      eventSent: latestDelivery?.status === 'sent',
      lastEvent: latestDelivery ? {
        eventId: latestDelivery.event_id,
        eventName: latestDelivery.event_name,
        status: latestDelivery.status,
        createdAt: latestDelivery.created_at,
        processedAt: latestDelivery.processed_at,
        httpStatus: providerResult.http_status || null,
        eventsReceived: providerResult.events_received || 0,
        errorCode: providerResult.error_code || null,
      } : null,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({
      configured: true,
      datasetId,
      authorized: false,
      reason: 'meta_unreachable',
      eventSent: false,
    }, { status: 502, headers: { 'Cache-Control': 'private, no-store' } });
  }
}

export const dynamic = 'force-dynamic';
