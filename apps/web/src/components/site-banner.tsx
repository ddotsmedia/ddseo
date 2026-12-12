/** Announcement and maintenance notice from the admin settings (public endpoint, short server-side cache). Renders nothing when empty. */
const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";
export async function SiteBanner({ locale }: { locale: string }) {
  let c: { bannerEn?: string; bannerAr?: string; maintenance?: boolean } | null = null;
  // Hard 3 s cap by racing (Next's cached fetch does not always honour an abort signal): a hung API must never hold the page.
  try { const r = await Promise.race([fetch(`${API}/api/site-config`, { next: { revalidate: 15 } }), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000))]); c = r.ok ? await r.json() : null; } catch { c = null; }
  const text = (locale === "ar" ? c?.bannerAr || c?.bannerEn : c?.bannerEn || c?.bannerAr) ?? "";
  if (!text && !c?.maintenance) return null;
  return (
    <div role="status" className="border-b border-[var(--amber)] bg-[var(--warn-bg)] px-4 py-2 text-center text-sm text-[var(--warn)]">
      {c?.maintenance && <strong>{locale === "ar" ? "صيانة: قد تتأخر بعض الميزات. " : "Maintenance: some features may be slow. "}</strong>}{text}
    </div>
  );
}
