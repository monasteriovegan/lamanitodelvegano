export type PrintItem = {
  name: string;
  quantity: number;
  format: string;
  composition: string;
  notes: string;
  review: boolean;
};

export type PrintOrder = {
  id: string;
  number: string;
  date: string;
  customer: string;
  instagram: string;
  phone: string;
  address: string;
  zone: string;
  paymentStatus: string;
  notes: string;
  items: PrintItem[];
};

const clean = (value: unknown) => String(value ?? '').trim();
const escape = (value: unknown) => clean(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');

export function toPrintOrder(order: any): PrintOrder {
  let address = order.shipping_address || {};
  if (typeof address === 'string') {
    try { address = JSON.parse(address); } catch { address = { direccion: address }; }
  }
  const items = Array.isArray(order.items) ? order.items : Array.isArray(order.order_items) ? order.order_items : [];
  return {
    id: String(order.id),
    number: clean(order.order_number) || 'MAN-' + String(order.id),
    date: clean(order.delivery_date),
    customer: clean(order.customer_name) || 'Sin nombre',
    instagram: clean(order.instagram_username),
    phone: clean(order.customer_phone),
    address: [address?.direccion || address?.address_line1, address?.comuna || order.comuna].filter(Boolean).join(', '),
    zone: clean(order.shipping_zone_name),
    paymentStatus: clean(order.payment_status),
    notes: clean(order.notes),
    items: items.map((item: any) => ({
      name: (clean(item.product_name || item.nombre) || 'Producto').replace(/\s*\[PRECIO POR REVISAR\]\s*/i, '').trim(),
      quantity: Number(item.quantity || item.qty || 1),
      format: clean(item.formato),
      composition: clean(item.variedad) || (Array.isArray(item.selections) ? item.selections.map((s: any) => `${Number(s.quantity || 1)}× ${clean(s.label || s.name)}`).join(', ') : ''),
      notes: clean(item.notas),
      review: Boolean(item.custom) && Number(item.unit_price || item.precio || 0) === 0 && /PRECIO POR REVISAR/i.test(clean(item.nombre || item.product_name)),
    })),
  };
}

function dateLabel(value: string) {
  if (!value) return 'Sin fecha';
  const date = new Date(value.slice(0, 10) + 'T12:00:00');
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function itemDetail(item: PrintItem) {
  return [item.format, item.composition, item.notes && 'Obs. ' + item.notes].filter(Boolean).map(escape).join(' · ');
}

function itemList(items: PrintItem[]) {
  return items.map((item) => `<li><strong>${escape(item.quantity)} × ${escape(item.name)}</strong>${item.review ? ' <b>REVISAR</b>' : ''}${itemDetail(item) ? `<small>${itemDetail(item)}</small>` : ''}</li>`).join('');
}

export function buildOrderPrintDocument(orders: PrintOrder[], kind: 'production' | 'dispatch'): string {
  const title = kind === 'production' ? 'Orden de producción' : 'Orden de despacho';
  let body: string;
  if (kind === 'production') {
    const grouped = new Map<string, PrintItem>();
    for (const order of orders) for (const item of order.items) {
      if (item.review) continue;
      const key = JSON.stringify([item.name, item.format, item.composition, item.notes]);
      const existing = grouped.get(key);
      grouped.set(key, { ...item, quantity: (existing?.quantity || 0) + item.quantity });
    }
    const summary = [...grouped.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    body = `<section><h2>Resumen para preparar</h2><ul>${itemList(summary) || '<li>Sin productos para preparar.</li>'}</ul></section>
      <section><h2>Detalle por pedido</h2>${orders.map((order) => `<article><h3>${escape(order.number)}</h3><ul>${itemList(order.items)}</ul>${order.notes ? `<p>Indicaciones del cliente: ${escape(order.notes)}</p>` : ''}</article>`).join('')}</section>`;
  } else {
    const sorted = [...orders].sort((a, b) => (a.zone || a.address || 'ZZZ').localeCompare(b.zone || b.address || 'ZZZ', 'es') || a.customer.localeCompare(b.customer, 'es'));
    body = sorted.map((order) => `<article><h2>${escape(order.number)} · ${escape(order.customer)}</h2>
      ${order.instagram ? `<p>Instagram · ${escape(order.instagram)}</p>` : ''}
      <p><strong>Fecha</strong> · ${escape(dateLabel(order.date))}</p>
      <p><strong>Zona</strong> · ${escape(order.zone || 'Sin zona registrada')}</p>
      <p><strong>Dirección</strong> · ${escape(order.address || 'Sin dirección registrada. Confirmar retiro o despacho.')}</p>
      <p><strong>Teléfono</strong> · ${escape(order.phone || 'Sin teléfono')}</p>
      ${order.paymentStatus && order.paymentStatus !== 'paid' ? '<p><strong>Pago pendiente de revisión</strong></p>' : ''}
      <ul>${itemList(order.items)}</ul>${order.notes ? `<p>Indicaciones del cliente: ${escape(order.notes)}</p>` : ''}</article>`).join('');
  }
  const dates = [...new Set(orders.map((order) => dateLabel(order.date)))];
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${title}</title>
  <style>@page{size:A4;margin:13mm}*{box-sizing:border-box}body{font:14px/1.45 Arial,sans-serif;color:#17201b;margin:0}header{border-bottom:2px solid #173e2b;padding-bottom:10px;margin-bottom:16px}h1{font-size:25px;margin:3px 0}h2{font-size:18px;margin:0 0 8px}h3{font-size:15px;margin:0 0 5px}p{margin:4px 0;white-space:pre-wrap;overflow-wrap:anywhere}ul{padding-left:21px;margin:6px 0}li{margin:4px 0;break-inside:avoid}small{display:block;color:#333}article{border:1px solid #999;border-radius:6px;padding:10px;margin:0 0 10px;break-inside:avoid}section{margin-bottom:18px}header p{font-size:12px}@media screen{body{max-width:800px;margin:20px auto;padding:16px}}</style></head>
  <body><header><p>LA MANITO DEL VEGANO</p><h1>${title}</h1><p>${escape(dates.join(' · '))} · ${orders.length} pedido(s)</p></header>${body}</body></html>`;
}
