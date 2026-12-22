'use client';

import { useState } from 'react';
import { buildOrderPrintDocument, type PrintOrder } from '@/lib/orders/order-print';

export default function OrderPrintActions({ orders, batch = false }: { orders: PrintOrder[]; batch?: boolean }) {
  const [message, setMessage] = useState('');

  function print(kind: 'production' | 'dispatch' | 'combined') {
    if (!orders.length) return;
    const sheet = window.open('', '_blank', 'width=900,height=1000');
    if (!sheet) {
      setMessage('Permite las ventanas emergentes para imprimir.');
      return;
    }
    sheet.document.open();
    sheet.document.write(buildOrderPrintDocument(orders, kind));
    sheet.document.close();
    sheet.focus();
    sheet.print();
    setMessage('Se abrió la hoja para imprimir.');
    void (async () => {
      for (let index = 0; index < orders.length; index += 10) {
        await Promise.allSettled(orders.slice(index, index + 10).map((order) => fetch('/api/admin/orders/' + encodeURIComponent(order.id), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ print_action: 'mark_printed' }),
        })));
      }
    })();
  }

  return (
    <section className="rounded-2xl border border-neon/25 bg-neon/[0.05] p-4">
      <h2 className="font-display font-bold text-white">{batch ? 'Imprimir jornada' : 'Hojas del pedido'}</h2>
      <p className="mt-1 text-xs text-white/60">Producción y despacho en una hoja A4 por pedido, con línea para recortar. Sin valores monetarios.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={!orders.length} onClick={() => print('combined')} className="rounded-lg bg-neon px-4 py-2 text-sm font-bold text-[#020705] disabled:opacity-40">Imprimir ambas en una hoja</button>
        <button type="button" disabled={!orders.length} onClick={() => print('production')} className="rounded-lg bg-neon px-4 py-2 text-sm font-bold text-[#020705] disabled:opacity-40">Imprimir producción</button>
        <button type="button" disabled={!orders.length} onClick={() => print('dispatch')} className="rounded-lg border border-neon/40 px-4 py-2 text-sm font-bold text-neon disabled:opacity-40">Imprimir despacho</button>
      </div>
      {message && <p role="status" className="mt-2 text-xs text-white/70">{message}</p>}
    </section>
  );
}
