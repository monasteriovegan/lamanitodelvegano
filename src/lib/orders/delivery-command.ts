export function parseDeliveryCommand(text: string | null | undefined): number | null {
  const match = String(text || '').trim().match(/^entregado\s+#(?:MAN-)?([1-9]\d{0,8})\s*[✅📦.!]*$/iu);
  return match ? Number(match[1]) : null;
}
