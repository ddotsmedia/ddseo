import { t2 } from "@/lib/public-content";
import { whatsappDigits } from "./mobile-bar";

/** WhatsApp click-to-chat. Shows only when the owner has set a number in admin Settings; nothing is shown otherwise. */
export async function WhatsappButton({ locale }: { locale: string }) {
  const wa = await whatsappDigits();
  if (!wa) return null;
  return <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost" data-testid="whatsapp-contact">{t2({ en: "Chat on WhatsApp", ar: "تحدث عبر واتساب" }, locale)}</a>;
}
