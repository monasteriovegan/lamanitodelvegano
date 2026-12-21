export const PAYMENT_CHANNELS = ['payment_link','web_checkout','bank_transfer','cash','other'] as const;
export type PaymentChannel = typeof PAYMENT_CHANNELS[number];
const labels: Record<PaymentChannel,string> = {
  payment_link: 'Link de pago',
  web_checkout: 'Checkout web',
  bank_transfer: 'Transferencia bancaria',
  cash: 'Efectivo',
  other: 'Otra vía',
};
export function paymentChannelLabel(value: unknown) {
  return labels[String(value) as PaymentChannel] || 'Vía de pago sin registrar';
}
