import { createHmac, timingSafeEqual } from 'node:crypto';

export function recoverySignature(cartId: string, expires: number, secret = process.env.CART_RECOVERY_SECRET || process.env.CRON_SECRET || '') {
  if (!secret) throw new Error('cart_recovery_secret_missing');
  return createHmac('sha256', secret).update(`${cartId}.${expires}`).digest('hex');
}

export function validRecoverySignature(cartId: string, expires: number, signature: string, now = Date.now(), secret?: string) {
  if (!Number.isSafeInteger(expires) || expires * 1000 < now || expires * 1000 > now + 15 * 24 * 60 * 60 * 1000) return false;
  try {
    const expected = Buffer.from(recoverySignature(cartId, expires, secret), 'hex');
    const supplied = Buffer.from(signature, 'hex');
    return expected.length === supplied.length && timingSafeEqual(expected, supplied);
  } catch {
    return false;
  }
}

export function cartReminderStage(attempts: number, inactivityMs: number): 1 | 2 | null {
  if (attempts === 0 && inactivityMs >= 30 * 60 * 1000) return 1;
  if (attempts === 1 && inactivityMs >= 3 * 60 * 60 * 1000) return 2;
  return null;
}
