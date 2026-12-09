import * as tls from "node:tls";

/** Site-level probes. Each takes an injected fetch/connect so the caller owns SSRF guards and timeouts; null = unknown. */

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

/** Reads the certificate expiry date over TLS. Returns null on any failure (unknown). */
export function connectTlsValidTo(host: string, timeoutMs = 10_000): Promise<Date | null> {
  return new Promise((resolve) => {
    const socket = tls.connect({ host, port: 443, servername: host, timeout: timeoutMs }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      resolve(cert?.valid_to ? new Date(cert.valid_to) : null);
    });
    socket.on("timeout", () => { socket.destroy(); resolve(null); });
    socket.on("error", () => resolve(null));
  });
}
