import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import type { ItemCarrito } from '@/types/domain';
import { BusinessRepository } from '@/lib/repositories/business-repository';

/**
 * Guarda (upsert) el estado del carrito en progreso apenas el cliente deja
 * un email o teléfono en el checkout — sin esperar a que complete la
 * compra. Lo llama el checkout con debounce (ver ClienteFormExtras), no en
 * cada tecla.
 *
 * No es información sensible de pago (no hay tarjetas ni tokens acá), así
 * que usar el service client directo es aceptable — igual queda detrás de
 * RLS para cualquier lectura desde el cliente (anon no puede leer esta
 * tabla, ver rls-policies.sql).
 */
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { nombre, email, telefono, items, subtotal } = body as {
    nombre?: string;
    email?: string;
    telefono?: string;
    items: ItemCarrito[];
    subtotal: number;
    attribution?: Record<string, unknown>;
  };

  const contactEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const contactPhone = typeof telefono === 'string' ? telefono.trim() : '';
  const identificador = contactEmail || contactPhone;
  if (!identificador || !items || items.length === 0) {
    return NextResponse.json({ ok: true }); // nada que guardar todavía
  }

  const supabase = createSupabaseServiceClient();
  const business = await new BusinessRepository(supabase).requireDefault();

  // upsert manual por identificador: busca un carrito no recuperado con el
  // mismo email o teléfono en las últimas 24h y lo actualiza; si no existe,
  // crea uno nuevo. Evita duplicar filas por cada guardado incremental.
  // Never overwrite or reopen a cart already linked to a saved order.
  // Filter using native equality predicates rather than constructing raw OR expressions.
  let query = supabase.from('carritos_abandonados')
    .select('id,metadata').eq('business_unit_id',business.id).eq('recuperado',false)
    .is('order_id',null).eq('contactado',false)
    .gte('created_at',new Date(Date.now()-24*60*60*1000).toISOString());
  query = contactEmail ? query.eq('email',contactEmail) : query.eq('telefono',contactPhone);
  const { data: existente, error: lookupError } = await query.order('created_at',{ascending:false}).limit(1).maybeSingle();
  if (lookupError) return NextResponse.json({ok:false},{status:500});

  const attributionKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'fbc', 'fbp', 'landing_page', 'referrer'];
  const attribution = Object.fromEntries(attributionKeys.flatMap((key) => {
    const value = body.attribution?.[key];
    return typeof value === 'string' && value.length <= 500 ? [[key, value]] : [];
  }));
  const payload = {
    identificador,
    nombre: nombre || null,
    email: contactEmail || null,
    telefono: contactPhone || null,
    business_unit_id: business.id,
    items,
    subtotal,
    last_activity_at: new Date().toISOString(),
    contactado: false,
    source_channel: 'web',
    metadata: { ...(existente?.metadata && typeof existente.metadata === 'object' ? existente.metadata : {}), storefront_attribution: attribution },
  };

  if (existente) {
    await supabase.from('carritos_abandonados').update(payload).eq('id', existente.id).is('order_id',null).eq('contactado',false);
  } else {
    await supabase.from('carritos_abandonados').insert(payload);
  }

  return NextResponse.json({ ok: true });
}
