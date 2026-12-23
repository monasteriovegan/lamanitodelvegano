import { ONLINE_SALES_PAUSED } from '@/lib/catalog/online-sales';

export function OutOfStockBadge() {
  if (!ONLINE_SALES_PAUSED) return null;
  return (
    <span className="pointer-events-none absolute inset-x-0 top-[42%] z-30 block bg-red-700 px-2 py-2 text-center text-sm font-extrabold uppercase tracking-[0.18em] text-white shadow-[0_3px_12px_rgba(0,0,0,0.55)] sm:py-2.5 sm:text-base">
      Sin stock
    </span>
  );
}
