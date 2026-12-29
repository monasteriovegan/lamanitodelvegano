import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { validRecoverySignature } from '@/lib/cart/recovery';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const cartId = req.nextUrl.searchParams.get('id') || '';
  const signature = req.nextUrl.searchParams.get('sig') || '';
  const expires = Number(req.nextUrl.searchParams.get('exp'));
  if (!cartId || !signature || !validRecoverySignature(cartId, expires, signature)) {
    return NextResponse.json({ error: 'Este enlace ya no es válido.' }, { status: 400 });
  }
  const db = createSupabaseServiceClient();
  const { data: cart, error } = await db.from('carritos_abandonados')
    .select('items,recuperado')
    .eq('id', cartId)
    .maybeSingle();
  if (error || !cart || cart.recuperado || !Array.isArray(cart.items)) {
    return NextResponse.json({ error: 'El carrito ya no está disponible.' }, { status: 404 });
  }
  return NextResponse.json({ items: cart.items }, { headers: { 'Cache-Control': 'no-store' } });
}
