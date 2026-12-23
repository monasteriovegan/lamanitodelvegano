'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import type { Producto } from '@/types/domain';
import { ProductPurchasePanel } from '@/components/tienda/ProductPurchasePanel';
import { trackViewContent } from '@/lib/analytics/client';
import { SafeStorageImage } from '@/components/media/SafeStorageImage';
import { OutOfStockBadge } from '@/components/tienda/OutOfStockBadge';
import { christmasAddonSku, christmasAddonPrice } from '@/lib/catalog/christmas-specials';

export function VistaProducto({ producto, variantSku, related = [] }: { producto: Producto; variantSku?: string; related?: Producto[] }) {
  // ViewContent / view_item: se dispara una sola vez al entrar a la página
  // del producto — es el evento que Meta/Google usan para armar públicos
  // de retargeting ("gente que vio este producto y no compró").
  useEffect(() => {
    trackViewContent({ id: producto.sku || producto.id, name: producto.nombre, price: producto.precio });
  }, [producto.id, producto.sku, producto.nombre, producto.precio]);

  return (
    <main className="px-4 pt-[92px] pb-10 max-w-[520px] mx-auto">
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link
          href="/#catalogo"
          className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(0,255,179,0.22)] bg-white/[0.04] px-3 py-2 text-xs font-semibold text-neon transition-colors hover:bg-[rgba(0,255,179,0.1)]"
        >
          ← Volver a productos
        </Link>
        <Link
          href="/"
          className="text-xs font-semibold text-white/55 underline-offset-4 hover:text-white hover:underline"
        >
          Inicio
        </Link>
      </div>

      <div
        className="w-full min-h-[240px] rounded-2xl flex items-center justify-center text-7xl mb-5 overflow-hidden relative"
        style={{ background: producto.color_fondo || '#1B4332', maxHeight: 'min(78vh, 720px)' }}
      >
        <SafeStorageImage
          src={producto.imagen_url}
          alt={producto.nombre}
          className="relative z-10 block w-full h-auto object-contain"
          style={{ maxHeight: 'min(78vh, 720px)' }}
          fallback={<span>{producto.emoji || '🌱'}</span>}
        />
        <OutOfStockBadge />
      </div>

      <h1 className="font-display font-bold text-2xl text-white mb-1.5">{producto.nombre}</h1>
      {producto.descripcion && (
        <p className="text-sm text-white/75 leading-relaxed mb-4">{producto.descripcion}</p>
      )}

      <ProductPurchasePanel producto={producto} initialVariantSku={variantSku} />
      {related.length > 0 && <section className="mt-8 border-t border-white/10 pt-5">
        <h2 className="font-display text-xl font-bold text-white">Completa tu pedido con 20% de descuento</h2>
        <p className="mt-1 mb-4 text-sm text-white/75">Oferta exclusiva al llevar un especial navideño en el mismo carrito. ¡Aprovecha el mismo despacho!</p>
        <div className="space-y-3">
          {related.map((item) => {
            const variant = item.variants?.find((v) => christmasAddonSku(v.sku));
            if (!variant) return null;
            return <Link key={item.id} href={`/productos/${item.slug}${variant?.sku ? '?variant=' + encodeURIComponent(variant.sku) : ''}`} className="flex gap-3 items-center rounded-xl border border-white/10 bg-white/5 p-3 hover:border-neon">
              <SafeStorageImage src={item.imagen_url} alt={item.nombre} className="h-20 w-20 rounded-lg object-contain" fallback={<span>{item.emoji}</span>} />
              <div className="flex-1 min-w-0"><p className="text-sm font-bold text-white">{item.nombre}</p><p className="text-xs text-white/70">{variant.name}</p><div className="mt-1 flex flex-wrap gap-2 items-baseline"><s className="text-xs text-white/55">${variant.price.toLocaleString('es-CL')}</s><span className="text-lg font-extrabold text-neon">${christmasAddonPrice(variant.price).toLocaleString('es-CL')}</span><span className="rounded bg-neon/15 px-1.5 py-0.5 text-[10px] font-bold text-neon">-20%</span></div></div>
              <span className="rounded-lg bg-neon px-2.5 py-2 text-xs font-bold text-[#020705]">Elegir →</span>
            </Link>;
          })}
        </div>
      </section>}

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Link
          href="/#catalogo"
          className="rounded-full border border-[rgba(0,255,179,0.22)] bg-white/[0.04] px-4 py-3 text-center text-xs font-bold text-neon transition-colors hover:bg-[rgba(0,255,179,0.1)]"
        >
          Seguir comprando
        </Link>
        <Link
          href="/checkout"
          className="rounded-full bg-white/[0.08] px-4 py-3 text-center text-xs font-bold text-white transition-colors hover:bg-white/[0.14]"
        >
          Ir al checkout
        </Link>
      </div>
    </main>
  );
}
