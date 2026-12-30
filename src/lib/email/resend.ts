import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { externalSideEffectsBlocked } from '@/lib/runtime/preview-safety';

/**
 * Cliente de Resend (https://resend.com) vía su API REST directa, sin
 * instalar el SDK oficial — evita una dependencia más y Resend expone todo
 * lo necesario por REST. RESEND_API_KEY en entorno de servidor tiene
 * prioridad sobre la clave histórica de integraciones_secretas para permitir
 * una rotación segura desde Vercel.
 *
 * No se pudo probar contra la API real de Resend en este entorno (sin
 * salida de red hacia api.resend.com).
 *
 * Requiere haber verificado un dominio propio en Resend para el campo
 * `resend_from_email` (ej. "pedidos@lamanitodelvegano.cl") — con el dominio
 * de prueba de Resend los emails no llegan de forma confiable a todos los
 * proveedores.
 */
type EnviarResultado = { ok: true; id: string } | { ok: false; error: string };

export async function enviarEmail(opts: { to: string; subject: string; html: string; idempotencyKey?: string }): Promise<EnviarResultado> {
  if (externalSideEffectsBlocked()) {
    return { ok: false, error: 'Envío bloqueado por el modo seguro de Preview.' };
  }
  const supabase = createSupabaseServiceClient();
  const { data: config } = await supabase
    .from('integraciones_secretas')
    .select('resend_api_key, resend_from_email')
    .eq('id', 'global')
    .maybeSingle();

  const apiKey = process.env.RESEND_API_KEY || config?.resend_api_key;
  const from = config?.resend_from_email;

  if (!apiKey || !from) {
    return { ok: false, error: 'Resend no está configurado (falta API key o email remitente en /admin/integraciones).' };
  }

  if (!opts.to) {
    return { ok: false, error: 'El pedido no tiene email de contacto — no se envía.' };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: `La Manito Del Vegano <${from}>`,
        to: [opts.to],
        subject: opts.subject,
        html: opts.html,
      }),
    });

    if (!response.ok) {
      const detalle = await response.text();
      return { ok: false, error: `Resend respondió ${response.status}: ${detalle}` };
    }

    const payload = await response.json().catch(() => ({})) as { id?: string };
    if (!payload.id) return { ok: false, error: 'Resend aceptó la solicitud sin devolver un ID verificable.' };
    return { ok: true, id: payload.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Error desconocido enviando email.' };
  }
}
