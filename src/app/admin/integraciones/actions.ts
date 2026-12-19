'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/supabase/require-role';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { setupMetaMessaging } from '@/lib/meta/setup-messaging';
import { resolveMetaPixelId } from '@/lib/meta/effective-config';

const META_APP_ID = '1691394752113175';
const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

function submittedSecret(formData: FormData, name: string) {
  return String(formData.get(name) || '').trim();
}

async function validateGroqKey(apiKey: string) {
  const response = await fetch(`${GROQ_BASE_URL}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`groq_key_invalid:${response.status}`);
}

async function tryExchangeMetaToken(token: string | null) {
  if (!token || !process.env.META_APP_SECRET) return token;

  try {
    const version = process.env.META_GRAPH_VERSION || 'v26.0';
    const url = new URL(`https://graph.facebook.com/${version}/oauth/access_token`);
    url.searchParams.set('grant_type', 'fb_exchange_token');
    url.searchParams.set('client_id', process.env.META_APP_ID || META_APP_ID);
    url.searchParams.set('client_secret', process.env.META_APP_SECRET);
    url.searchParams.set('fb_exchange_token', token);

    const response = await fetch(url, { cache: 'no-store' });
    const body = await response.json().catch(() => ({}));
    if (response.ok && body?.access_token) return String(body.access_token);
  } catch (error) {
    console.warn('meta_token_exchange_failed', {
      message: error instanceof Error ? error.message : 'unknown',
    });
  }

  return token;
}

export async function guardarIntegraciones(formData: FormData) {
  await requireRole(['admin']);

  const supabase = createSupabaseServiceClient();
  const [{ data: current }, { data: currentGroq }] = await Promise.all([
    supabase.from('integraciones_secretas').select('*').eq('id', 'global').maybeSingle(),
    supabase.from('ai_provider_credentials').select('provider,api_key,base_url,enabled').eq('provider', 'groq').maybeSingle(),
  ]);

  const newGroqKey = submittedSecret(formData, 'groq_api_key');
  if (newGroqKey) await validateGroqKey(newGroqKey);

  const newMetaToken = submittedSecret(formData, 'wa_access_token');
  const durableMetaToken = newMetaToken
    ? await tryExchangeMetaToken(newMetaToken)
    : current?.wa_access_token || null;
  const verifyToken = submittedSecret(formData, 'wa_verify_token') || current?.wa_verify_token || null;

  const payload = {
    id: 'global',
    flow_enabled: formData.get('flow_enabled') === 'on',
    flow_sandbox: formData.get('flow_sandbox') === 'on',
    flow_api_key: submittedSecret(formData, 'flow_api_key') || current?.flow_api_key || null,
    flow_secret_key: submittedSecret(formData, 'flow_secret_key') || current?.flow_secret_key || null,
    mp_access_token: submittedSecret(formData, 'mp_access_token') || current?.mp_access_token || null,
    gemini_api_key: submittedSecret(formData, 'gemini_api_key') || current?.gemini_api_key || null,
    wa_access_token: durableMetaToken,
    wa_verify_token: verifyToken,
    wa_phone_number_id: String(formData.get('wa_phone_number_id') || '').trim() || current?.wa_phone_number_id || null,
    resend_api_key: submittedSecret(formData, 'resend_api_key') || current?.resend_api_key || null,
    resend_from_email: String(formData.get('resend_from_email') || '').trim() || current?.resend_from_email || null,
    meta_pixel_id: resolveMetaPixelId(String(formData.get('meta_pixel_id') || '').trim() || current?.meta_pixel_id),
    ga4_measurement_id: String(formData.get('ga4_measurement_id') || '').trim() || current?.ga4_measurement_id || null,
  };

  const { error } = await supabase.from('integraciones_secretas').upsert(payload);
  if (error) throw new Error(error.message);

  const groqKey = newGroqKey || currentGroq?.api_key || '';
  if (groqKey) {
    const { error: groqError } = await supabase.from('ai_provider_credentials').upsert({
      provider: 'groq',
      api_key: groqKey,
      base_url: GROQ_BASE_URL,
      enabled: formData.get('groq_enabled') === 'on',
      metadata: { compatible_api: 'openai_chat_completions' },
      updated_at: new Date().toISOString(),
    }, { onConflict: 'provider' });
    if (groqError) throw new Error(groqError.message);
  }

  if (newMetaToken && durableMetaToken) {
    try {
      const setup = await setupMetaMessaging(durableMetaToken, { verifyToken });
      console.info('meta_messaging_setup', {
        ok: setup.ok,
        tokenValid: setup.tokenValid,
        instagramAppSubscription: setup.instagramAppSubscription?.ok ?? false,
        pageSubscription: setup.pageSubscription?.ok ?? false,
        wabaSubscription: setup.wabaSubscription?.ok ?? false,
        warnings: setup.warnings,
      });
    } catch (setupError) {
      console.warn('meta_messaging_setup_failed', {
        message: setupError instanceof Error ? setupError.message : 'unknown',
      });
    }
  }

  revalidatePath('/admin/integraciones');
  revalidatePath('/admin/agentes');
  revalidatePath('/admin/conversaciones');
  revalidatePath('/', 'layout');
}

async function metaMutation(path: string, token: string, parameters: Record<string, string>) {
  const version = process.env.META_GRAPH_VERSION || 'v26.0';
  const body = new URLSearchParams({ ...parameters, access_token: token });
  const response = await fetch(`https://graph.facebook.com/${version}/${path}`, {
    method: 'POST',
    body,
    cache: 'no-store',
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`meta_pixel_mutation_failed:${response.status}:${result?.error?.message || 'unknown'}`);
  return result as { id?: string; success?: boolean };
}

export async function crearMetaPixel() {
  await requireRole(['admin']);
  const db = createSupabaseServiceClient();
  const { data: config } = await db
    .from('integraciones_secretas')
    .select('wa_access_token,meta_pixel_id')
    .eq('id', 'global')
    .maybeSingle();
  if (!config?.wa_access_token) throw new Error('meta_token_not_configured');
  if (config.meta_pixel_id) return;

  const version = process.env.META_GRAPH_VERSION || 'v26.0';
  const businessesUrl = new URL(`https://graph.facebook.com/${version}/me/businesses`);
  businessesUrl.searchParams.set('fields', 'id,name,owned_ad_accounts{id,name,account_status}');
  businessesUrl.searchParams.set('access_token', config.wa_access_token);
  const businessesResponse = await fetch(businessesUrl, { cache: 'no-store' });
  const businessesBody = await businessesResponse.json().catch(() => ({}));
  if (!businessesResponse.ok) throw new Error(`meta_business_lookup_failed:${businessesResponse.status}`);
  const business = (businessesBody?.data || []).find((entry: { name?: string }) => /manito/i.test(entry.name || ''));
  if (!business?.id) throw new Error('meta_business_not_found');

  const pixelsUrl = new URL(`https://graph.facebook.com/${version}/${business.id}/owned_pixels`);
  pixelsUrl.searchParams.set('fields', 'id,name');
  pixelsUrl.searchParams.set('access_token', config.wa_access_token);
  const pixelsResponse = await fetch(pixelsUrl, { cache: 'no-store' });
  const pixelsBody = await pixelsResponse.json().catch(() => ({}));
  if (!pixelsResponse.ok) throw new Error(`meta_pixel_lookup_failed:${pixelsResponse.status}`);

  let pixelId = pixelsBody?.data?.[0]?.id as string | undefined;
  if (!pixelId) {
    const created = await metaMutation(`${business.id}/adspixels`, config.wa_access_token, {
      name: 'La Manito del Vegano — Web',
    });
    pixelId = created.id;
  }
  if (!pixelId) throw new Error('meta_pixel_id_missing_after_create');

  const activeAccount = business.owned_ad_accounts?.data?.find((account: { account_status?: number }) => account.account_status === 1);
  if (activeAccount?.id) {
    try {
      await metaMutation(`${pixelId}/shared_accounts`, config.wa_access_token, { account_id: activeAccount.id });
    } catch (error) {
      console.warn('meta_pixel_share_failed', { message: error instanceof Error ? error.message : 'unknown' });
    }
  }

  const { error } = await db.from('integraciones_secretas').update({ meta_pixel_id: pixelId }).eq('id', 'global');
  if (error) throw new Error(error.message);
  revalidatePath('/admin/integraciones');
  revalidatePath('/', 'layout');
}
