import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

/** 32-byte key from TOKEN_ENC_KEY (64 hex chars). Fails loudly instead of falling back to a weak key. */
export function encKeyFromEnv(env: NodeJS.ProcessEnv = process.env): Buffer {
  const hex = env.TOKEN_ENC_KEY ?? "";
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error("TOKEN_ENC_KEY must be 64 hex characters (32 bytes)");
  return Buffer.from(hex, "hex");
}

/** AES-256-GCM. Layout: iv(12) | tag(16) | ciphertext. The optional aad binds a token to its owner row. */
export function encryptSecret(plaintext: string, key: Buffer, aad?: string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  if (aad) c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}

export function decryptSecret(blob: Buffer, key: Buffer, aad?: string): string {
  if (blob.length < 29) throw new Error("ciphertext too short");
  const d = createDecipheriv("aes-256-gcm", key, blob.subarray(0, 12));
  d.setAuthTag(blob.subarray(12, 28));
  if (aad) d.setAAD(Buffer.from(aad));
  return Buffer.concat([d.update(blob.subarray(28)), d.final()]).toString("utf8");
}

const stateKey = (key: Buffer) => Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), "ddseo-oauth-state", 32));
const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** Signed, expiring OAuth state (HMAC-SHA256 over the payload, key derived from TOKEN_ENC_KEY). */
export function signState(payload: Record<string, unknown>, key: Buffer, ttlSeconds = 600, now = Date.now()): string {
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(now / 1000) + ttlSeconds }));
  return `${body}.${b64(createHmac("sha256", stateKey(key)).update(body).digest())}`;
}

export function verifyState<T extends Record<string, unknown>>(state: string, key: Buffer, now = Date.now()): T | null {
  const [body, sig] = state.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", stateKey(key)).update(body).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { exp?: number };
    return typeof p.exp === "number" && p.exp * 1000 > now ? p : null;
  } catch { return null; }
}
