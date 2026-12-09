import * as tls from "node:tls";
import { guardedFetch } from "./fetch.js";
import { checkUrl, guardedLookup, type GuardOptions } from "./ssrf.js";

/** Site-level probes. Pure helpers take an injected fetch/connect; the guarded* factories below route through ssrf.ts. null = unknown. */

/** Does http://host/ redirect to https://? false = evidence it does not; null = could not check. */
export async function checkHttpToHttps(
  origin: string,
  probe: (url: string) => Promise<{ status: number | null; location?: string | null }>,
): Promise<boolean | null> {
  const httpUrl = origin.replace(/^https:/, "http:").replace(/\/$/, "") + "/";
  try {
    const r = await probe(httpUrl);
    if (r.status == null) return null;
    return [301, 302, 307, 308].includes(r.status) && !!r.location && r.location.startsWith("https://");
  } catch {
    return null;
  }
}

export function tlsDaysLeft(validTo: Date, now: Date = new Date()): number {
  return Math.floor((validTo.getTime() - now.getTime()) / 86_400_000);
}

/** Reads the certificate expiry date over TLS, with the SSRF guard on URL and DNS. Null on any failure (unknown). */
export function connectTlsValidTo(host: string, guard: GuardOptions = {}, timeoutMs = 10_000): Promise<Date | null> {
  return new Promise((resolve) => {
    try { checkUrl(`https://${host}/`, guard); } catch { return resolve(null); }
    const socket = tls.connect({ host, port: 443, servername: host, timeout: timeoutMs, lookup: guardedLookup(guard) }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      resolve(cert?.valid_to ? new Date(cert.valid_to) : null);
    });
    socket.on("timeout", () => { socket.destroy(); resolve(null); });
    socket.on("error", () => resolve(null));
  });
}

/** What the worker injects into a crawl job. Real implementations are guarded; tests inject fakes. */
export interface SiteProbeFns {
  headStatus(url: string): Promise<number | null>;
  httpProbe(url: string): Promise<{ status: number | null; location?: string | null }>;
  tlsValidTo(host: string): Promise<Date | null>;
}

/** Real probes: every request goes through guardedFetch / guardedLookup (ssrf.ts), HEAD with a GET fallback for servers that reject HEAD. */
export function guardedProbes(guard: GuardOptions = {}, userAgent?: string): SiteProbeFns {
  const base = { guard, userAgent, timeoutMs: 8000, maxBytes: 256 * 1024 };
  return {
    async headStatus(url) {
      let r = await guardedFetch(url, { ...base, method: "HEAD", maxRedirects: 3 });
      if (r.ok && (r.status === 405 || r.status === 501)) r = await guardedFetch(url, { ...base, maxRedirects: 3 });
      return r.ok ? r.status : null;
    },
    async httpProbe(url) {
      const r = await guardedFetch(url, { ...base, method: "HEAD", maxRedirects: 0 });
      return { status: r.status, location: r.headers.location ?? null };
    },
    tlsValidTo: (host) => connectTlsValidTo(host, guard),
  };
}
