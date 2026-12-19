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
  try {
    // Read-only identity check: proves that this exact token can access this
    // exact dataset, without sending a synthetic event or purchase.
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

    return NextResponse.json({
      configured: true,
      datasetId,
      authorized: response.ok && body.id === datasetId && !authRejected,
      metaStatus: response.status,
      returnedDatasetId: body.id || null,
      returnedDatasetName: body.name || null,
      metaErrorCode: body.error?.code || null,
      metaErrorSubcode: body.error?.error_subcode || null,
      metaErrorType: body.error?.type || null,
      metaErrorMessage: body.error?.message || null,
      fbtraceId: body.error?.fbtrace_id || null,
      eventSent: false,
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
