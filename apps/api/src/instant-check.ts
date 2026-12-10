import { checkAiBots } from "@ddseo/crawler";

export type CheckStatus = "good" | "warn" | "bad" | "unknown";
export type CheckId = "indexable" | "ai_crawlers" | "title_meta" | "mobile_speed" | "schema";
export interface InstantCheck { id: CheckId; status: CheckStatus; facts: Record<string, string | number | boolean | null> }
export interface InstantInput { status: number | null; headers: Record<string, string>; html: string | null; ms: number; robotsStatus: number | null; robotsTxt: string | null }

const attr = (tag: string, name: string) => new RegExp(`${name}\s*=\s*["']([^"']*)["']`, "i").exec(tag)?.[1] ?? null;
function metaContent(html: string, name: string): string | null {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) if (attr(m[0], "name")?.toLowerCase() === name) return attr(m[0], "content");
  return null;
}
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

/** Pure analysis of what one public home-page fetch shows. Five plain checks, each with its facts; no composite score. */
export function analyseInstant(i: InstantInput): InstantCheck[] {
  const html = i.html ?? "";
  const robotsRead = i.robotsStatus === 200 && i.robotsTxt !== null;
  const robotsEff = robotsRead ? i.robotsTxt : i.robotsStatus === 404 ? "" : null;   // a missing robots.txt allows everything; an unreadable one is unknown
  // 1) indexable
  const noindexMeta = /noindex/i.test(metaContent(html, "robots") ?? "") || /noindex/i.test(metaContent(html, "googlebot") ?? "");
  const noindexHeader = /noindex/i.test(i.headers["x-robots-tag"] ?? "");
  const googlebot = robotsEff === null ? "unknown" : checkAiBots(robotsEff, "https://x.invalid", ["Googlebot"])[0]!.status;
  const indexable: InstantCheck = i.status !== 200
    ? { id: "indexable", status: i.status === null ? "unknown" : "bad", facts: { httpStatus: i.status, noindex: null, robotsBlocked: null } }
    : { id: "indexable", status: noindexMeta || noindexHeader || googlebot === "blocked" ? "bad" : googlebot === "unknown" ? "warn" : "good", facts: { httpStatus: i.status, noindex: noindexMeta || noindexHeader, robotsBlocked: googlebot === "unknown" ? null : googlebot === "blocked" } };
  // 2) AI crawlers
  const bots = robotsEff === null ? null : checkAiBots(robotsEff, "https://x.invalid");
  const blocked = bots ? bots.filter((b) => b.status === "blocked").length : null;
  const ai: InstantCheck = { id: "ai_crawlers", status: bots === null ? "unknown" : blocked === 0 ? "good" : blocked === bots.length ? "bad" : "warn", facts: { blocked, total: bots?.length ?? null } };
  // 3) title and description
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ""), desc = decode(metaContent(html, "description") ?? "");
  const tOk = title.length >= 15 && title.length <= 65, dOk = desc.length >= 70 && desc.length <= 170;
  const tm: InstantCheck = { id: "title_meta", status: !title ? "bad" : tOk && dOk ? "good" : "warn", facts: { titleLength: title.length, descriptionLength: desc.length, titleOk: tOk, descriptionOk: dOk } };
  // 4) mobile speed band: an estimate from this one fetch (response time, page weight, viewport tag), never a lab score. PageSpeed Insights replaces it when a key exists.
  const kb = Math.round(Buffer.byteLength(html) / 1024), viewport = /<meta[^>]+name=["']viewport["']/i.test(html);
  const band = i.status !== 200 ? null : i.ms > 2500 || kb > 1000 ? "slow" : i.ms > 900 || kb > 300 || !viewport ? "ok" : "fast";
  const speed: InstantCheck = { id: "mobile_speed", status: band === null ? "unknown" : band === "fast" ? "good" : band === "ok" ? "warn" : "bad", facts: { band, responseMs: i.ms, pageKb: kb, viewport, method: "estimate" } };
  // 5) structured data
  const types = new Set<string>();
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const walk = (x: unknown): void => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") { const o = x as Record<string, unknown>; for (const t of [o["@type"]].flat()) if (typeof t === "string") types.add(t); walk(o["@graph"]); } }; walk(JSON.parse(m[1]!)); } catch { /* invalid JSON-LD is not counted */ }
  }
  const schema: InstantCheck = { id: "schema", status: i.status !== 200 ? "unknown" : types.size ? "good" : "warn", facts: { types: [...types].slice(0, 6).join(", ") || null, count: types.size } };
  return [indexable, ai, tm, speed, schema];
}
