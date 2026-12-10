/**
 * Access-log analysis (combined log format). Bots are classified by user agent; Googlebot and Bingbot claims are verified by reverse DNS
 * with forward confirmation (injected resolver). IP addresses are used only for that verification and never stored. AI crawlers have no
 * standard verification, so their hits are reported as "claimed by user agent".
 */
export const LOGS_VERSION = "logs-v1";
export const LOG_AI_BOTS = ["GPTBot", "ChatGPT-User", "OAI-SearchBot", "ClaudeBot", "Claude-User", "PerplexityBot", "Perplexity-User", "Google-Extended", "CCBot", "meta-externalagent", "meta-externalfetcher", "Bytespider", "Amazonbot", "Applebot-Extended"] as const;

export interface LogHit { ip: string; at: Date; method: string; path: string; status: number; ua: string }
const LINE = /^(\S+) \S+ \S+ \[([^\]]+)\] "(\S+) (\S+)[^"]*" (\d{3}) \S+(?: "[^"]*" "([^"]*)")?/;
const MONTHS: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
export function parseLogLine(line: string): LogHit | null {
  const m = LINE.exec(line);
  if (!m) return null;
  const t = /^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/.exec(m[2]!);
  if (!t || MONTHS[t[2]!] === undefined) return null;
  const off = (t[7] === "-" ? -1 : 1) * (Number(t[8]) * 60 + Number(t[9]));
  const at = new Date(Date.UTC(Number(t[3]), MONTHS[t[2]!]!, Number(t[1]), Number(t[4]), Number(t[5]) - off, Number(t[6])));
  return { ip: m[1]!, at, method: m[3]!, path: m[4]!, status: Number(m[5]), ua: m[6] ?? "" };
}

export type BotName = "Googlebot" | "Bingbot" | (typeof LOG_AI_BOTS)[number];
export function classifyBot(ua: string): BotName | null {
  const u = ua.toLowerCase();
  for (const b of LOG_AI_BOTS) if (u.includes(b.toLowerCase())) return b;
  if (/googlebot|adsbot-google|google-inspectiontool/.test(u)) return "Googlebot";
  if (/bingbot/.test(u)) return "Bingbot";
  return null;
}
const RDNS: Partial<Record<BotName, RegExp>> = { Googlebot: /\.(googlebot|google)\.com$/, Bingbot: /\.search\.msn\.com$/ };
export interface Resolver { reverse(ip: string): Promise<string[]>; forward(host: string): Promise<string[]> }
/** true = verified, false = the claim failed verification, null = the bot type has no verification method (reported as claimed only). */
export async function verifyBot(bot: BotName, ip: string, r: Resolver): Promise<boolean | null> {
  const re = RDNS[bot];
  if (!re) return null;
  try {
    for (const h of await r.reverse(ip)) if (re.test(h.toLowerCase()) && (await r.forward(h)).includes(ip)) return true;
    return false;
  } catch { return false; }
}

export interface BotDay { day: string; bot: BotName; verified: boolean | null; hits: number; byStatus: Record<string, number>; topUrls: { path: string; hits: number }[] }
/** Aggregates per day, bot and verification state. IPs are dropped here: only counts leave this function. */
export async function analyseLogs(text: string, resolver: Resolver, o: { maxIps?: number } = {}) {
  const hits: (LogHit & { bot: BotName })[] = [];
  let lines = 0, parsed = 0;
  for (const line of text.split(/\r?\n/)) { if (!line.trim()) continue; lines++; const h = parseLogLine(line); if (!h) continue; parsed++; const bot = classifyBot(h.ua); if (bot) hits.push({ ...h, bot }); }
  const verdict = new Map<string, boolean | null>();
  let unchecked = 0;
  for (const h of hits) {
    const key = `${h.bot}|${h.ip}`;
    if (verdict.has(key)) continue;
    if (!RDNS[h.bot]) { verdict.set(key, null); continue; }
    if ([...verdict.keys()].filter((k) => RDNS[k.split("|")[0] as BotName]).length >= (o.maxIps ?? 300)) { verdict.set(key, false); unchecked++; continue; }
    verdict.set(key, await verifyBot(h.bot, h.ip, resolver));
  }
  const groups = new Map<string, { day: string; bot: BotName; verified: boolean | null; hits: number; byStatus: Record<string, number>; urls: Map<string, number> }>();
  for (const h of hits) {
    const v = verdict.get(`${h.bot}|${h.ip}`) ?? null, day = h.at.toISOString().slice(0, 10), k = `${day}|${h.bot}|${v}`;
    const g: { day: string; bot: BotName; verified: boolean | null; hits: number; byStatus: Record<string, number>; urls: Map<string, number> } = groups.get(k) ?? { day, bot: h.bot, verified: v, hits: 0, byStatus: {}, urls: new Map() };
    g.hits++; g.byStatus[String(h.status)] = (g.byStatus[String(h.status)] ?? 0) + 1;
    const path = h.path.split("#")[0]!; g.urls.set(path, (g.urls.get(path) ?? 0) + 1);
    groups.set(k, g);
  }
  const days: BotDay[] = [...groups.values()].map((g) => ({ day: g.day, bot: g.bot, verified: g.verified, hits: g.hits, byStatus: g.byStatus, topUrls: [...g.urls].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 100).map(([path, n]) => ({ path, hits: n })) }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.bot.localeCompare(b.bot));
  return { lines, parsed, botHits: hits.length, days, unverifiedBecauseOfCap: unchecked };
}

/** Crawl budget from verified Googlebot hits (worth reading on sites over about 10,000 URLs): where the hits go. null when there are no verified hits. */
export function crawlBudget(days: BotDay[], knownPaths: Set<string>) {
  const g = days.filter((d) => d.bot === "Googlebot" && d.verified === true);
  const total = g.reduce((a, d) => a + d.hits, 0);
  if (!total) return null;
  const urls = new Map<string, number>();
  for (const d of g) for (const u of d.topUrls) urls.set(u.path, (urls.get(u.path) ?? 0) + u.hits);
  const counted = [...urls].reduce((a, [, n]) => a + n, 0);
  const sum = (f: (p: string) => boolean) => [...urls].filter(([p]) => f(p)).reduce((a, [, n]) => a + n, 0);
  const errors = g.reduce((a, d) => a + Object.entries(d.byStatus).filter(([s]) => Number(s) >= 400).reduce((x, [, n]) => x + n, 0), 0);
  return { verifiedGooglebotHits: total, parameterUrlShare: counted ? sum((p) => p.includes("?")) / counted : null, errorShare: errors / total, notInCrawlShare: counted && knownPaths.size ? sum((p) => !knownPaths.has(p.split("?")[0]!)) / counted : null,
    note: "Shares are over the most-hit URLs per day (top 100). Information only." };
}
