'use client';

import { createElement, useState, type ImgHTMLAttributes, type ReactNode } from 'react';

type ImageElementInput = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onError'> & {
  src?: string | null;
  fallback?: ReactNode;
  onFailure: () => void;
};

const LEGACY_IMAGE_REPLACEMENTS: Record<string, string> = {
  '/campaigns/cyber-day-chocolatoso-2026/barra-xl.webp': '/campaigns/cyber-day-chocolatoso-2026/barras-configurables.webp',
  '/campaigns/cyber-day-chocolatoso-2026/barras.webp': '/campaigns/cyber-day-chocolatoso-2026/hero-duo-barras.webp',
  '/storage/v1/object/public/productos/ads-media/2026-10-01/1790877111796-232b67de-24d7-44cd-a433-5cb8d9be7c68.png': '/products/bombones-artesanales.webp',
};

function resolveImageSource(src?: string | null) {
  if (!src) return src;

  try {
    const url = new URL(src, typeof window === 'undefined' ? 'https://lamanitodelvegano.cl' : window.location.origin);
    const replacement = LEGACY_IMAGE_REPLACEMENTS[url.pathname];
    if (replacement) return replacement;

    if (url.hostname === 'supabase.lamanitodelvegano.cl' && url.pathname.startsWith('/storage/v1/object/public/')) {
      const supabaseOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (supabaseOrigin) {
        const canonical = new URL(supabaseOrigin);
        canonical.pathname = url.pathname;
        canonical.search = url.search;
        canonical.hash = url.hash;
        return canonical.toString();
      }
    }
  } catch {
    // Keep invalid or relative paths intact so the normal fallback can handle them.
  }

  return src;
}

export function buildStorageImageElement({ src, fallback = null, onFailure, ...imageProps }: ImageElementInput) {
  if (!src) return fallback;
  return createElement('img', { loading: 'lazy', decoding: 'async', ...imageProps, src, onError: onFailure });
}

type SafeStorageImageProps = Omit<ImageElementInput, 'onFailure'>;

export function SafeStorageImage({ src, fallback = null, ...imageProps }: SafeStorageImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolvedSrc = resolveImageSource(src);
  const activeSrc = resolvedSrc && failedSrc === resolvedSrc ? null : resolvedSrc;

  return buildStorageImageElement({
    ...imageProps,
    src: activeSrc,
    fallback,
    onFailure: () => setFailedSrc(resolvedSrc || null),
  });
}
