import type { Metadata } from 'next';
import './globals.css';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { AnalyticsScripts } from '@/components/layout/AnalyticsScripts';
import { CartProvider } from '@/lib/cart/CartContext';
import { Suspense } from 'react';
import { OFFICIAL_SITE_URL } from '@/lib/site-url';
import { resolveMetaPixelId } from '@/lib/meta/effective-config';

export const metadata: Metadata = {
  metadataBase: new URL(OFFICIAL_SITE_URL),
  alternates: { canonical: '/' },
  title: {
    default: 'La Manito Del Vegano 🌱 | Comida Vegana Artesanal en Santiago y Pucón',
    template: '%s | La Manito Del Vegano',
  },
  description:
    'Taller 100% plant-based en Santiago y Pucón. Empanadas veganas, pies artesanales y el primer manjar de semilla de cáñamo de Chile. Delivery a todo Santiago.',
  keywords: ['comida vegana chile', 'empanadas veganas', 'manjar de cáñamo', 'pie vegano', 'delivery vegano santiago'],
  openGraph: {
    title: 'La Manito Del Vegano 🌱',
    description: 'Comida vegana que enamora. Elaborada con amor y conciencia en Santiago y Pucón.',
    url: OFFICIAL_SITE_URL,
    siteName: 'La Manito Del Vegano',
    locale: 'es_CL',
    type: 'website',
  },
  robots: { index: true, follow: true },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const supabase = createSupabaseServiceClient();
  const { data: integraciones } = await supabase
    .from('integraciones_secretas')
    .select('meta_pixel_id, ga4_measurement_id')
    .eq('id', 'global')
    .maybeSingle();

  return (
    <html lang="es">
      <body className="antialiased">
        <Suspense fallback={null}>
          <AnalyticsScripts
            metaPixelId={resolveMetaPixelId(integraciones?.meta_pixel_id)}
            ga4Id={integraciones?.ga4_measurement_id}
          />
        </Suspense>
        <CartProvider>{children}</CartProvider>
      </body>
    </html>
  );
}
