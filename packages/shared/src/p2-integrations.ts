// Post-launch P2 (plan 2T): actions board, outgoing webhooks and chat hooks, public API keys and OpenAPI, referral. Pure helpers.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { toCsv } from "./roadmap.js";

// ---------------------------------------------------------------- Actions board
export const BOARD_COLUMNS = ["todo", "in_progress", "verify", "done"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];
export const columnOf = (status: string): BoardColumn => status === "in_progress" ? "in_progress" : status === "awaiting_verification" || status === "failed_verification" ? "verify" : status === "verified" || status === "done" ? "done" : "todo";
export const COLUMN_LABEL: Record<BoardColumn, { en: string; ar: string }> = { todo: { en: "To do", ar: "للتنفيذ" }, in_progress: { en: "In progress", ar: "قيد التنفيذ" }, verify: { en: "Verify", ar: "للتحقق" }, done: { en: "Done", ar: "تم" } };

type Bi = { en: string; ar: string };
export type MoveResult = { allowed: true; status: string } | { allowed: false; reason: Bi };

/**
 * Which moves a card may make. A card tied to a finding is only Done after a re-crawl proves the fix (technical_status verified), so it can enter Verify only through
 * "Request verification" (the board calls that endpoint) and never be dragged into Done. A card with no finding is a to-do someone ticks off by hand ('done', never 'verified').
 */
export function moveRule(card: { status: string; hasFinding: boolean }, to: BoardColumn): MoveResult {
  const from = columnOf(card.status);
  if (from === to) return { allowed: true, status: card.status };
  if (card.status === "awaiting_verification") return { allowed: false, reason: { en: "A re-check is running for this card. Wait for the result.", ar: "جارٍ إعادة الفحص لهذه البطاقة. انتظر النتيجة." } };
  if (card.status === "verified") return { allowed: false, reason: { en: "Verified by a re-crawl: it stays done.", ar: "تم التحقق منها بإعادة الزحف: تبقى منجزة." } };
  if (to === "todo" || to === "in_progress") return { allowed: true, status: to };
  if (to === "verify") return card.hasFinding ? { allowed: false, reason: { en: "Use \"Request verification\": DDSEO re-crawls the affected pages first.", ar: "استخدم «طلب التحقق»: يعيد DDSEO زحف الصفحات المتأثرة أولًا." } } : { allowed: false, reason: { en: "Only cards tied to a finding can be verified by re-crawl. Move this one to Done.", ar: "يمكن التحقق بإعادة الزحف فقط من البطاقات المرتبطة بمشكلة. انقلها إلى «تم»." } };
  return card.hasFinding ? { allowed: false, reason: { en: "This card is done only when a re-crawl confirms the fix. Request verification.", ar: "تُنجز هذه البطاقة فقط عندما تؤكد إعادة الزحف الإصلاح. اطلب التحقق." } } : { allowed: true, status: "done" };
}

export interface BoardCardRow { id: string; title: string; status: string; dueDate: string | null; assignee: string | null; severity: string | null; priority: number; notes: string | null; url?: string }
export type BoardFormat = "csv" | "trello" | "asana" | "jira";
const col = (s: string) => COLUMN_LABEL[columnOf(s)].en;
const desc = (c: BoardCardRow) => [c.notes, c.url].filter(Boolean).join("\n");
const jiraPri = (c: BoardCardRow) => c.severity === "critical" ? "Highest" : c.severity === "high" ? "High" : c.severity === "low" ? "Low" : "Medium";
/** Each tool's own import layout, so the file opens with no mapping step. */
export function boardRows(cards: BoardCardRow[], format: BoardFormat): Record<string, string | number>[] {
  switch (format) {
    case "trello": return cards.map((c) => ({ "Card Name": c.title, "Card Description": desc(c), List: col(c.status), "Due Date": c.dueDate ?? "", Members: c.assignee ?? "", Labels: c.severity ?? "" }));
    case "asana": return cards.map((c) => ({ Name: c.title, Description: desc(c), "Assignee Email": c.assignee ?? "", "Due Date": c.dueDate ?? "", "Section/Column": col(c.status), Priority: c.severity ?? "" }));
    case "jira": return cards.map((c) => ({ Summary: c.title, Description: desc(c), "Issue Type": "Task", Priority: jiraPri(c), Status: col(c.status), Assignee: c.assignee ?? "", "Due Date": c.dueDate ?? "" }));
    default: return cards.map((c) => ({ id: c.id, title: c.title, column: col(c.status), status: c.status, due_date: c.dueDate ?? "", assignee: c.assignee ?? "", severity: c.severity ?? "", priority: c.priority, notes: c.notes ?? "" }));
  }
}
export const boardCsv = (cards: BoardCardRow[], format: BoardFormat) => cards.length ? toCsv(boardRows(cards, format)) : "";
/** JSON payloads for a webhook (Zapier/Make) that creates cards in Trello, Asana or Jira. */
export function boardWebhookPayload(cards: BoardCardRow[], format: Exclude<BoardFormat, "csv">) {
  if (format === "trello") return cards.map((c) => ({ name: c.title, desc: desc(c), due: c.dueDate, list: col(c.status), labels: c.severity ? [c.severity] : [] }));
  if (format === "asana") return cards.map((c) => ({ data: { name: c.title, notes: desc(c), due_on: c.dueDate, assignee: c.assignee, memberships: [{ section: col(c.status) }] } }));
  return cards.map((c) => ({ fields: { summary: c.title, description: desc(c), issuetype: { name: "Task" }, priority: { name: jiraPri(c) }, duedate: c.dueDate, ...(c.assignee ? { assignee: { emailAddress: c.assignee } } : {}) } }));
}

// ---------------------------------------------------------------- Outgoing webhooks and chat hooks
export const WEBHOOK_EVENTS = ["finding.created", "crawl.completed", "rank.changed", "monitor.alert"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
export type EndpointKind = "webhook" | "slack" | "teams" | "gchat";
export const ENDPOINT_KINDS: readonly EndpointKind[] = ["webhook", "slack", "teams", "gchat"];
/** A chat hook URL is only accepted for the vendor's own hosts, so a "Slack" hook can never point at an arbitrary server. */
export const CHAT_HOSTS: Record<Exclude<EndpointKind, "webhook">, RegExp> = {
  slack: /^hooks\.slack\.com$/i,
  teams: /^([a-z0-9-]+\.)?(webhook\.office\.com|outlook\.office\.com|logic\.azure\.com|powerplatform\.com|environment\.api\.powerplatform\.com)$/i,
  gchat: /^chat\.googleapis\.com$/i,
};
export function endpointUrlProblem(kind: EndpointKind, raw: string): string | null {
  let u: URL; try { u = new URL(raw); } catch { return "Enter a full https:// address."; }
  if (u.protocol !== "https:") return "Only https:// addresses are accepted.";
  if (u.username || u.password) return "The address must not contain a username or password.";
  if (kind !== "webhook" && !CHAT_HOSTS[kind].test(u.hostname)) return kind === "slack" ? "A Slack incoming webhook starts with https://hooks.slack.com/." : kind === "teams" ? "Use the webhook URL from a Microsoft Teams workflow or connector." : "A Google Chat webhook starts with https://chat.googleapis.com/.";
  return null;
}
export const newWebhookSecret = () => `whsec_${randomBytes(24).toString("base64url")}`;
/** X-DDSEO-Signature = sha256 HMAC over "<timestamp>.<body>" with the endpoint secret. */
export const signWebhook = (secret: string, timestamp: string, body: string) => createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
export function verifyWebhook(secret: string, timestamp: string, body: string, signature: string): boolean {
  const a = Buffer.from(signWebhook(secret, timestamp, body)), b = Buffer.from(signature.replace(/^sha256=/, ""));
  return a.length === b.length && timingSafeEqual(a, b);
}
export const MAX_DELIVERY_ATTEMPTS = 4;
export const retryDelayMs = (attempt: number) => [60_000, 5 * 60_000, 30 * 60_000][Math.min(attempt - 1, 2)]!;
export const AUTO_DISABLE_FAILURES = 25;

export interface EventEnvelope { id: string; event: WebhookEvent; createdAt: string; orgId: string; projectId: string | null; data: Record<string, unknown> }
/** One short line for Slack, Teams and Google Chat (all three accept {"text": ...}). */
export function chatLine(e: { event: WebhookEvent; data: Record<string, unknown> }, project: string, lang: "en" | "ar"): string {
  const d = e.data, ar = lang === "ar";
  switch (e.event) {
    case "finding.created": return ar ? `DDSEO · ${project}: مشكلة جديدة (${d.severity}) ${d.title ?? d.ruleId} على ${d.affected} صفحة` : `DDSEO · ${project}: new ${d.severity} issue "${d.title ?? d.ruleId}" on ${d.affected} page(s)`;
    case "crawl.completed": return ar ? `DDSEO · ${project}: اكتمل الزحف (${d.pages} صفحة)` : `DDSEO · ${project}: crawl finished (${d.pages} pages)`;
    case "rank.changed": return ar ? `DDSEO · ${project}: "${d.keyword}" ${d.from ?? "خارج النتائج"} ← ${d.to ?? "خارج النتائج"}` : `DDSEO · ${project}: "${d.keyword}" moved ${d.from ?? "out of results"} -> ${d.to ?? "out of results"}`;
    case "monitor.alert": return `DDSEO · ${project}: ${d.text ?? d.kind}`;
  }
}
export const chatBody = (text: string) => ({ text });

// ---------------------------------------------------------------- Public API keys
export const API_KEY_RE = /^ddk_[0-9a-f]{12}_[A-Za-z0-9_-]{32}$/;
export function newApiKey(): { key: string; prefix: string; hash: string } {
  const id = randomBytes(6).toString("hex"), secret = randomBytes(24).toString("base64url");
  const key = `ddk_${id}_${secret}`;
  return { key, prefix: `ddk_${id}`, hash: hashApiKey(key) };
}
export const hashApiKey = (key: string) => createHash("sha256").update(key).digest("hex");
/** Requests per hour per key, by plan. */
export const API_RATE_PER_HOUR = { free: 100, growth: 1000, internal: 5000 } as const;
export const MAX_ACTIVE_API_KEYS = 10;
export const LOOKER_DATASETS = ["findings", "ranks", "actions", "ai_metrics"] as const;
export type LookerDataset = (typeof LOOKER_DATASETS)[number];
/** Looker Studio / Sheets friendly: snake_case header, ISO dates, plain numbers, no BOM, no formulas. */
export const lookerCsv = (rows: Record<string, string | number>[], headers: string[]) => rows.length ? toCsv(rows) : headers.join(",") + "\r\n";

export function openApiSpec(baseUrl: string) {
  const idParam = { name: "projectId", in: "path", required: true, schema: { type: "string", format: "uuid" } };
  const ok = (desc: string, schema: unknown) => ({ "200": { description: desc, content: { "application/json": { schema } } }, "401": { description: "Missing, invalid or revoked API key" }, "404": { description: "Not found in this workspace" }, "429": { description: "Rate limit reached for the plan (see Retry-After)" } });
  return {
    openapi: "3.0.3",
    info: { title: "DDSEO public API", version: "1.0.0", description: "Read-only access to your workspace data. Send your key as `Authorization: Bearer ddk_...`. Rank and AI figures are DDSEO's own derived values; raw provider data is never returned. Limits per key per hour: free 100, growth 1000." },
    servers: [{ url: baseUrl }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } },
    security: [{ bearer: [] }],
    paths: {
      "/api/v1/projects": { get: { summary: "List projects", responses: ok("Projects", { type: "array", items: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, domain: { type: "string" }, rootUrl: { type: "string" } } } }) } },
      "/api/v1/projects/{projectId}/findings": { get: { summary: "Audit findings", parameters: [idParam, { name: "state", in: "query", schema: { type: "string", enum: ["open", "in_action", "resolved", "dismissed"] } }, { name: "severity", in: "query", schema: { type: "string", enum: ["critical", "high", "medium", "low"] } }, { name: "limit", in: "query", schema: { type: "integer", maximum: 500, default: 100 } }], responses: ok("Findings", { type: "array", items: { type: "object", properties: { id: { type: "string" }, ruleId: { type: "string" }, severity: { type: "string" }, state: { type: "string" }, affectedUrls: { type: "integer" }, firstSeen: { type: "string", format: "date-time" } } } }) } },
      "/api/v1/projects/{projectId}/ranks": { get: { summary: "Latest tracked keyword positions (own site only)", parameters: [idParam], responses: ok("Ranks", { type: "array", items: { type: "object", properties: { keyword: { type: "string" }, position: { type: "integer", nullable: true, description: "null = not in the checked results" }, previousPosition: { type: "integer", nullable: true }, url: { type: "string", nullable: true }, checkedAt: { type: "string", format: "date-time" } } } }) } },
      "/api/v1/projects/{projectId}/ai-metrics": { get: { summary: "AI answer mention and citation rates, last 28 days, per assistant", parameters: [idParam], responses: ok("AI metrics", { type: "array", items: { type: "object", properties: { surface: { type: "string" }, answers: { type: "integer" }, mentions: { type: "integer" }, mentionRate: { type: "number", nullable: true, description: "null when there were no answers (never 0)" }, citations: { type: "integer" } } } }) } },
      "/api/v1/projects/{projectId}/export/{dataset}.csv": { get: { summary: "CSV for Looker Studio, Sheets or BI tools", description: "Also accepts `?key=` for tools that cannot send headers. Use a dedicated key for this.", parameters: [idParam, { name: "dataset", in: "path", required: true, schema: { type: "string", enum: [...LOOKER_DATASETS] } }], responses: { "200": { description: "CSV", content: { "text/csv": { schema: { type: "string" } } } } } } },
    },
  };
}

// ---------------------------------------------------------------- Referral
export const REFERRAL_DAYS = 30;
export const REFERRAL_MAX_REWARDS = 12;
const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const makeReferralCode = () => Array.from(randomBytes(8), (b) => REF_ALPHABET[b % REF_ALPHABET.length]).join("");
export const normaliseReferralCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const isReferralCode = (s: string) => new RegExp(`^[${REF_ALPHABET}]{8}$`).test(s);
