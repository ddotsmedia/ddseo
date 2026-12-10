import type pg from "pg";

export interface MailMessage { to: string; kind: string; subject: string; body: string; dedupeKey?: string }
/** Provider call. Injected in tests; default is Resend when RESEND_API_KEY is set. Returns true on success. */
export type SendFn = (m: MailMessage) => Promise<boolean>;

export const resendSend: SendFn = async (m) => {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ from: process.env.MAIL_FROM ?? "DDSEO <no-reply@ddotsseo.com>", to: [m.to], subject: m.subject, text: m.body }) });
    return r.ok;
  } catch { return false; }
};

/** Every email goes through the outbox first (audit trail + dedupe). Without a provider it stays 'no_provider' and nothing is lost. */
export async function sendMail(pool: pg.Pool, m: MailMessage, send: SendFn = resendSend): Promise<"sent" | "failed" | "no_provider" | "duplicate"> {
  const ins = await pool.query("INSERT INTO email_outbox (to_email, kind, subject, body, dedupe_key) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id", [m.to, m.kind, m.subject, m.body, m.dedupeKey ?? null]);
  const id = ins.rows[0]?.id as string | undefined;
  if (!id) return "duplicate";
  if (!process.env.RESEND_API_KEY && send === resendSend) return (await pool.query("UPDATE email_outbox SET status = 'no_provider' WHERE id = $1", [id]), "no_provider");
  // Admin kill switch for the email provider: the message stays in the outbox as failed.
  const off = (await pool.query("SELECT 1 FROM admin_settings WHERE key = 'provider_off:resend'")).rows[0];
  const ok = off ? false : await send(m).catch(() => false);
  await pool.query("UPDATE email_outbox SET status = $2, sent_at = CASE WHEN $2 = 'sent' THEN now() END WHERE id = $1", [id, ok ? "sent" : "failed"]);
  return ok ? "sent" : "failed";
}

export type TurnstileFn = (token: string | undefined, ip: string) => Promise<boolean>;
/** Cloudflare Turnstile. No secret: accepted outside production (dev/fixtures), rejected in production. */
export const turnstileVerify: TurnstileFn = async (token, ip) => {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  if (!token) return false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: new URLSearchParams({ secret, response: token, remoteip: ip }) });
    return ((await r.json()) as { success?: boolean }).success === true;
  } catch { return false; }
};

export interface WhatsappMessage { to: string; text: string; dedupeKey?: string }
export type WhatsappFn = (m: WhatsappMessage) => Promise<boolean>;
/** WhatsApp Cloud API text message. Needs WHATSAPP_TOKEN + WHATSAPP_PHONE_ID (owner provides later); tests inject a fake. */
export const whatsappCloudSend: WhatsappFn = async (m) => {
  const token = process.env.WHATSAPP_TOKEN, id = process.env.WHATSAPP_PHONE_ID;
  if (!token || !id) return false;
  try {
    const r = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(id)}/messages`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", to: m.to.replace(/[^0-9]/g, ""), type: "text", text: { body: m.text } }) });
    return r.ok;
  } catch { return false; }
};
/** Same outbox as email (kind "whatsapp", to_email holds the number): audit trail, dedupe, and "no_provider" until keys exist. */
export async function sendWhatsapp(pool: pg.Pool, m: WhatsappMessage, send: WhatsappFn = whatsappCloudSend): Promise<"sent" | "failed" | "no_provider" | "duplicate"> {
  const ins = await pool.query("INSERT INTO email_outbox (to_email, kind, subject, body, dedupe_key) VALUES ($1,'whatsapp','WhatsApp',$2,$3) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id", [m.to, m.text, m.dedupeKey ?? null]);
  const id = ins.rows[0]?.id as string | undefined;
  if (!id) return "duplicate";
  if ((!process.env.WHATSAPP_TOKEN || !process.env.WHATSAPP_PHONE_ID) && send === whatsappCloudSend) return (await pool.query("UPDATE email_outbox SET status = 'no_provider' WHERE id = $1", [id]), "no_provider");
  const ok = await send(m).catch(() => false);
  await pool.query("UPDATE email_outbox SET status = $2, sent_at = CASE WHEN $2 = 'sent' THEN now() END WHERE id = $1", [id, ok ? "sent" : "failed"]);
  return ok ? "sent" : "failed";
}
