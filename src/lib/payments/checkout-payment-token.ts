import { createHmac, timingSafeEqual, createHash } from 'node:crypto';

const TTL_SECONDS = 30 * 60;
function secret() { return process.env.CHECKOUT_PAYMENT_SECRET || process.env.CRON_SECRET || ''; }

export function signCheckoutPayment(orderId: string, amount: number, now = Date.now(), key = secret()) {
  if (!key || !/^\d+$/.test(orderId) || !Number.isSafeInteger(amount) || amount <= 0) throw new Error('payment_session_unavailable');
  const expires = Math.floor(now / 1000) + TTL_SECONDS;
  const signature = createHmac('sha256', key).update(`checkout-payment-v1:${orderId}:${amount}:${expires}`).digest('hex');
  return `${expires}.${signature}`;
}

export function validCheckoutPayment(orderId: string, amount: number, token: unknown, now = Date.now(), key = secret()) {
  if (!key || typeof token !== 'string' || !/^\d+\.[0-9a-f]{64}$/.test(token) || !/^\d+$/.test(orderId) || !Number.isSafeInteger(amount) || amount <= 0) return false;
  const [expiresRaw, signature] = token.split('.');
  const expires = Number(expiresRaw);
  const current = Math.floor(now / 1000);
  if (!Number.isSafeInteger(expires) || expires < current || expires > current + TTL_SECONDS) return false;
  const expected = createHmac('sha256', key).update(`checkout-payment-v1:${orderId}:${amount}:${expires}`).digest('hex');
  return timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'));
}

export function cardAttemptKey(orderId: number, tokenizedCard: string) {
  return createHash('sha256').update(`lmv-card-v1:${orderId}:${tokenizedCard}`).digest('hex');
}
