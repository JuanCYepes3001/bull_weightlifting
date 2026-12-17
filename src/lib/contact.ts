// WhatsApp empresarial (el mismo de las páginas legales). Es un dato público.
// NEXT_PUBLIC_WHATSAPP_NUMBER permite cambiarlo sin tocar el código;
// `||` cubre también la variable definida pero vacía.
const DIGITS = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "573026096353").replace(/\D/g, "");

export const WHATSAPP_DISPLAY = /^57\d{10}$/.test(DIGITS)
  ? DIGITS.replace(/^(57)(\d{3})(\d{3})(\d{4})$/, "+$1 $2 $3 $4")
  : `+${DIGITS}`;

export function whatsAppUrl(message: string): string {
  return `https://wa.me/${DIGITS}?text=${encodeURIComponent(message)}`;
}
