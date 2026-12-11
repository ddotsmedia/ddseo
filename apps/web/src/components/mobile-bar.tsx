import Link from "next/link";
import { t2 } from "@/lib/public-content";
import { home } from "@/lib/paths";

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";
/** WhatsApp number from the admin settings (public site-config). Digits only; null when not set. */
export async function whatsappDigits(): Promise<string | null> {
  try {
    const r = await Promise.race([fetch(`${API}/api/site-config`, { next: { revalidate: 15 } }), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000))]);
    const n = r.ok ? ((await r.json()) as { whatsappNumber?: string | null }).whatsappNumber : null;
    const d = (n ?? "").replace(/[^0-9]/g, "");
    return d.length >= 7 ? d : null;
  } catch { return null; }
}

/** Sticky bottom bar on phones: free check + WhatsApp chat (WhatsApp shows only when the owner set a number in Settings). */
export async function MobileBar({ locale }: { locale: string }) {
  const wa = await whatsappDigits();
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-[var(--border)] bg-[var(--surface)] p-2 md:hidden" data-testid="mobile-bar">
      <Link href={`${home(locale)}#instant-check`} className="btn flex-1">{t2({ en: "Free check", ar: "فحص مجاني" }, locale)}</Link>
      {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost flex-1" data-testid="whatsapp-chat">{t2({ en: "Chat on WhatsApp", ar: "تحدث عبر واتساب" }, locale)}</a>}
    </div>
  );
}
