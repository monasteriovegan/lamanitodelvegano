import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import type { ItemCarrito } from '@/types/domain';
import { normalizePhone } from '@/lib/messaging/normalize';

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
  const { nombre, email, telefono, items, subtotal, attribution } = body as {
    nombre?: string;
    email?: string;
    telefono?: string;
    items: ItemCarrito[];
    subtotal: number;
    attribution?: Record<string, string>;
  };

  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedPhone = normalizePhone(String(telefono || ''));
  const identificador = normalizedEmail || normalizedPhone;
  if (!identificador || !items || items.length === 0) {
    return NextResponse.json({ ok: true }); // nada que guardar todavía
  }

  const supabase = createSupabaseServiceClient();

  // upsert manual por identificador: busca un carrito no recuperado con el
  // mismo email o teléfono en las últimas 24h y lo actualiza; si no existe,
  // crea uno nuevo. Evita duplicar filas por cada guardado incremental.
  const recentSince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  let existente: { id: string } | null = null;
  let lookupError: { message: string } | null = null;

  // Query each normalized identifier separately. This avoids interpolating
  // customer input into a PostgREST .or() expression and prevents one person
  // from accidentally merging multiple independent carts.
  if (normalizedEmail) {
    const result = await supabase
      .from('carritos_abandonados')
      .select('id')
      .eq('recuperado', false)
      .is('order_id', null)
      .eq('email', normalizedEmail)
      .gte('created_at', recentSince)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    existente = result.data;
    lookupError = result.error;
  }
  if (!existente && !lookupError && normalizedPhone) {
    const result = await supabase
      .from('carritos_abandonados')
      .select('id')
      .eq('recuperado', false)
      .is('order_id', null)
      .eq('telefono', normalizedPhone)
      .gte('created_at', recentSince)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    existente = result.data;
    lookupError = result.error;
  }
  if (lookupError) {
    console.error('abandoned_cart_lookup_failed', { reason: lookupError.message });
    return NextResponse.json({ error: 'No se pudo guardar el carrito.' }, { status: 500 });
  }

  const payload = {
    identificador,
    nombre: nombre || null,
    email: normalizedEmail || null,
    telefono: normalizedPhone || null,
    items,
    subtotal,
    last_activity_at: new Date().toISOString(),
    contactado: false,
    metadata: {
      source: 'web_checkout',
      attribution: attribution || {},
    },
  };

  if (existente) {
    const { error } = await supabase.from('carritos_abandonados').update(payload).eq('id', existente.id);
    if (error) {
      console.error('abandoned_cart_update_failed', { cartId: existente.id, reason: error.message });
      return NextResponse.json({ error: 'No se pudo actualizar el carrito.' }, { status: 500 });
    }
  } else {
    const { data, error } = await supabase.from('carritos_abandonados').insert(payload).select('id').single();
    if (error) {
      console.error('abandoned_cart_insert_failed', { reason: error.message });
      return NextResponse.json({ error: 'No se pudo guardar el carrito.' }, { status: 500 });
    }
    existente = data;
  }

  return NextResponse.json({ ok: true, carritoId: existente?.id || null });
}
