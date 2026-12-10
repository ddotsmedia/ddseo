import { Agent } from "undici";
import { guardedLookup, type GuardOptions } from "@ddseo/crawler";

export interface WpSite { siteUrl: string; username: string; appPassword: string }
export class WordPressError extends Error { constructor(public readonly reason: "unauthorized" | "forbidden" | "unavailable" | "bad_site", m: string) { super(m); this.name = "WordPressError"; } }

/** Request fetch that applies the SSRF guard at connect time (private and loopback addresses refused). */
export function guardedPostFetch(guard: GuardOptions = {}): typeof fetch {
  const dispatcher = new Agent({ connect: { lookup: guardedLookup(guard), timeout: 10_000 }, headersTimeout: 15_000, bodyTimeout: 15_000 });
  return ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, dispatcher } as RequestInit)) as typeof fetch;
}

/**
 * Creates a WordPress post as a DRAFT. The status is fixed in code: this function can never publish, whatever the caller passes.
 * Authentication is a WordPress application password, sent only to the customer's own site over HTTPS.
 */
export async function createWordPressDraft(site: WpSite, post: { title: string; html: string; excerpt?: string }, fetchFn: typeof fetch): Promise<{ id: number; editUrl: string | null }> {
  let base: URL;
  try { base = new URL(site.siteUrl); } catch { throw new WordPressError("bad_site", "invalid site address"); }
  if (base.protocol !== "https:") throw new WordPressError("bad_site", "WordPress must be reached over HTTPS");
  const res = await fetchFn(new URL("/wp-json/wp/v2/posts", base.origin).toString(), {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${site.username}:${site.appPassword}`).toString("base64")}`, "content-type": "application/json" },
    body: JSON.stringify({ title: post.title, content: post.html, excerpt: post.excerpt ?? "", status: "draft" }),
  }).catch(() => { throw new WordPressError("unavailable", "WordPress could not be reached"); });
  if (res.status === 401) throw new WordPressError("unauthorized", "WordPress rejected the credentials");
  if (res.status === 403) throw new WordPressError("forbidden", "this user cannot create posts");
  if (!res.ok) throw new WordPressError("unavailable", "WordPress returned an error");
  const b = (await res.json().catch(() => null)) as { id?: number; status?: string } | null;
  if (!b || typeof b.id !== "number") throw new WordPressError("unavailable", "unexpected WordPress response");
  if (b.status && b.status !== "draft") throw new WordPressError("unavailable", "WordPress did not keep the post as a draft");
  return { id: b.id, editUrl: new URL(`/wp-admin/post.php?post=${b.id}&action=edit`, base.origin).toString() };
}
