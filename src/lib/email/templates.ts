import type { Pedido, ItemCarrito } from '@/types/domain';
import { OFFICIAL_SITE_URL } from '@/lib/site-url';

/**
 * Plantillas de email. A propósito con fondo claro (no el verde bosque
 * oscuro del sitio) — los clientes de email (Gmail, Outlook, etc.) rendean
 * mal el dark mode custom y el contraste falla en muchos de ellos. El
 * acento neón de la marca se usa como color de detalle, no de fondo.
 */

const ESTILOS_BASE = `
  font-family: -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
  color: #1a1a1a;
  max-width: 480px;
  margin: 0 auto;
  padding: 32px 24px;
`;

function envoltorio(contenido: string): string {
  return `
    <div style="background:#f5f7f5; padding:24px 0;">
      <div style="${ESTILOS_BASE} background:#ffffff; border-radius:16px; border:1px solid #e5e5e5;">
        <p style="font-size:12px; letter-spacing:0.08em; text-transform:uppercase; color:#059669; font-weight:700; margin:0 0 16px;">
          La Manito Del Vegano
        </p>
        ${contenido}
        <p style="margin-top:32px; padding-top:16px; border-top:1px solid #eee; font-size:12px; color:#888;">
          100% plant-based · Santiago y Pucón
        </p>
      </div>
    </div>
  `;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function listaItems(items: ItemCarrito[]): string {
  return items
    .map(
      (it) => `
      <tr>
        <td style="padding:6px 0; font-size:14px;">${escapeHtml(it.emoji ?? '')} ${escapeHtml(it.nombre)} × ${Math.max(0, Number(it.qty || 0))}</td>
        <td style="padding:6px 0; font-size:14px; text-align:right;">$${(Number(it.precio || 0) * Number(it.qty || 0)).toLocaleString('es-CL')}</td>
      </tr>`
    )
    .join('');
}

function trackingBlock(trackingNumber?: string | null): string {
  if (!trackingNumber) return '';
  const url = `${OFFICIAL_SITE_URL}/seguimiento?id=${encodeURIComponent(trackingNumber)}`;
  return `<div style="margin:20px 0;padding:16px;background:#f3faf6;border:1px solid #d8eee2;border-radius:12px;">
    <p style="font-size:13px;color:#444;margin:0 0 8px;"><strong>Número de seguimiento:</strong> ${escapeHtml(trackingNumber)}</p>
    <a href="${escapeHtml(url)}" style="display:inline-block;background:#059669;color:white;text-decoration:none;padding:11px 18px;border-radius:999px;font-size:14px;font-weight:600;">Rastrear mi pedido</a>
  </div>`;
}

export function plantillaConfirmacionPedido(pedido: Pedido): string {
  const pickup = ['retiro en punto acordado', 'retiro en taller'].includes(pedido.zonaEnvio?.toLowerCase() || '');
  const name = escapeHtml(String(pedido.cliente.nombre || '').trim().split(/\s+/)[0] || '');
  const orderId = escapeHtml(pedido.id.slice(0, 8).toUpperCase());
  const pendingPayment = ['mercadopago', 'flow'].includes(String(pedido.metodoPago || '').toLowerCase());
  return envoltorio(`
    <h1 style="font-size:20px; margin:0 0 8px;">¡Gracias por tu pedido${name ? `, ${name}` : ''}! 🌱</h1>
    <p style="font-size:14px; color:#444; margin:0 0 20px;">
      Recibimos tu pedido <strong>#${orderId}</strong>. ${pendingPayment ? 'El pago está en proceso de confirmación; te enviaremos otro aviso cuando quede acreditado.' : 'Te mantendremos al tanto de su preparación y entrega.'} ${pickup ? 'Te contactaremos para coordinar el lugar y horario del retiro.' : 'Te avisaremos cuando vaya en camino.'}
    </p>
    <table style="width:100%; border-collapse:collapse;">
      ${listaItems(pedido.items)}
    </table>
    <div style="margin-top:16px; padding-top:12px; border-top:1px solid #eee; display:flex; justify-content:space-between; font-weight:700;">
      <table style="width:100%;"><tr>
        <td style="font-size:15px;">Total</td>
        <td style="font-size:15px; text-align:right;">$${Number(pedido.total || 0).toLocaleString('es-CL')}</td>
      </tr></table>
    </div>
    ${
      pedido.zonaEnvio
        ? `<p style="font-size:13px; color:#666; margin-top:12px;">${pickup ? '🌱 Retiro' : '📍 Envío a'} ${escapeHtml(pedido.zonaEnvio)}</p>`
        : ''
    }
    ${trackingBlock(pedido.trackingNumber)}
  `);
}

export function plantillaPedidoDespachado(pedido: Pedido): string {
  return envoltorio(`
    <h1 style="font-size:20px; margin:0 0 8px;">Tu pedido va en camino 🚚</h1>
    <p style="font-size:14px; color:#444; margin:0 0 20px;">
      Hola ${escapeHtml(String(pedido.cliente.nombre || '').trim().split(/\s+/)[0] || '')}, tu pedido <strong>#${escapeHtml(pedido.id.slice(0, 8).toUpperCase())}</strong> fue despachado.
    </p>
    <table style="width:100%; border-collapse:collapse;">
      ${listaItems(pedido.items)}
    </table>
    ${trackingBlock(pedido.trackingNumber)}
  `);
}

export function plantillaCarritoAbandonado(nombre: string, items: ItemCarrito[], subtotal: number, recoveryUrl = OFFICIAL_SITE_URL): string {
  const safeName = escapeHtml(nombre);
  const safeUrl = escapeHtml(recoveryUrl);
  return envoltorio(`
    <h1 style="font-size:20px; margin:0 0 8px;">${safeName ? `${safeName}, ` : ''}dejaste algo en tu carrito 🌿</h1>
    <p style="font-size:14px; color:#444; margin:0 0 20px;">
      Todavía te lo guardamos — termina tu pedido cuando quieras.
    </p>
    <table style="width:100%; border-collapse:collapse;">
      ${listaItems(items)}
    </table>
    <div style="margin-top:16px; padding-top:12px; border-top:1px solid #eee;">
      <table style="width:100%;"><tr>
        <td style="font-size:15px; font-weight:700;">Subtotal</td>
        <td style="font-size:15px; text-align:right; font-weight:700;">$${subtotal.toLocaleString('es-CL')}</td>
      </tr></table>
    </div>
    <a href="${safeUrl}" style="display:inline-block; margin-top:20px; background:#059669; color:#fff; text-decoration:none; padding:12px 24px; border-radius:9999px; font-size:14px; font-weight:600;">
      Terminar mi pedido
    </a>
  `);
}
