/** Google OAuth + Search Console + GA4 clients. Every call takes an injectable fetch so tests never touch the network. */
export type FetchFn = typeof fetch;

export const GOOGLE_SCOPES = {
  gsc: "https://www.googleapis.com/auth/webmasters.readonly",
  ga4: "https://www.googleapis.com/auth/analytics.readonly",
  merchant: "https://www.googleapis.com/auth/content",          // Merchant API product feed status (opt-in)
  business: "https://www.googleapis.com/auth/business.manage",  // Google Business Profile (opt-in; needs Google API access approval)
} as const;
export type GoogleService = keyof typeof GOOGLE_SCOPES;

export interface GoogleConfig { clientId: string; clientSecret: string; redirectUri: string }

export function googleConfigFromEnv(env: NodeJS.ProcessEnv = process.env): GoogleConfig | null {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, GOOGLE_REDIRECT_URI: redirectUri } = env;
  return clientId && clientSecret && redirectUri ? { clientId, clientSecret, redirectUri } : null;
}

export interface GoogleTokens { accessToken: string; refreshToken: string | null; expiresAt: string; scopes: string[] }

/** Errors that mean the user must reconnect (token revoked or expired) vs. transient failures. */
export class GoogleAuthError extends Error {
  constructor(public readonly reason: "invalid_grant" | "unauthorized" | "forbidden", message: string) { super(message); this.name = "GoogleAuthError"; }
}
export class GoogleApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); this.name = "GoogleApiError"; }
}

export function buildAuthUrl(cfg: GoogleConfig, o: { state: string; services: GoogleService[] }): string {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: "code",
    scope: o.services.map((s) => GOOGLE_SCOPES[s]).join(" "),
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state: o.state,
  }).toString();
  return u.toString();
}

async function tokenRequest(cfg: GoogleConfig, params: Record<string, string>, fetchFn: FetchFn, now: Date): Promise<GoogleTokens> {
  const res = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...params }).toString(),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) {
    if (body.error === "invalid_grant") throw new GoogleAuthError("invalid_grant", body.error_description ?? "invalid_grant");
    throw new GoogleApiError(res.status, body.error_description ?? body.error ?? `token endpoint ${res.status}`);
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? null,
    expiresAt: new Date(now.getTime() + (body.expires_in ?? 3600) * 1000).toISOString(),
    scopes: (body.scope ?? "").split(" ").filter(Boolean),
  };
}

export const exchangeCode = (cfg: GoogleConfig, code: string, fetchFn: FetchFn = fetch, now = new Date()) =>
  tokenRequest(cfg, { grant_type: "authorization_code", code, redirect_uri: cfg.redirectUri }, fetchFn, now);

/** Keeps the old refresh token when Google does not return a new one. */
export async function refreshTokens(cfg: GoogleConfig, current: GoogleTokens, fetchFn: FetchFn = fetch, now = new Date()): Promise<GoogleTokens> {
  if (!current.refreshToken) throw new GoogleAuthError("invalid_grant", "no refresh token stored");
  const fresh = await tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: current.refreshToken }, fetchFn, now);
  return { ...fresh, refreshToken: fresh.refreshToken ?? current.refreshToken, scopes: fresh.scopes.length ? fresh.scopes : current.scopes };
}

/** True when Google confirmed the revocation. */
export async function revokeToken(token: string, fetchFn: FetchFn = fetch): Promise<boolean> {
  try {
    const res = await fetchFn("https://oauth2.googleapis.com/revoke", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }).toString(),
    });
    return res.ok;
  } catch { return false; }
}

async function apiPost<T>(url: string, accessToken: string, body: unknown, fetchFn: FetchFn): Promise<T> {
  const res = await fetchFn(url, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 401) throw new GoogleAuthError("unauthorized", "access token rejected");
  if (res.status === 403) throw new GoogleAuthError("forbidden", "no access to this property");
  if (!res.ok) throw new GoogleApiError(res.status, `google api ${res.status}`);
  return (await res.json()) as T;
}

export interface GscRow { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }
export interface GscQuery { startDate: string; endDate: string; dimensions: ("date" | "page" | "query" | "country" | "device")[]; rowLimit?: number; type?: "web" | "discover" | "googleNews" | "news" | "image" | "video" }

/** Search Analytics. A response without rows means "no data", which callers must not turn into zeros. */
export async function gscSearchAnalytics(accessToken: string, siteUrl: string, q: GscQuery, fetchFn: FetchFn = fetch): Promise<GscRow[]> {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const { type, ...rest } = q;
  const out = await apiPost<{ rows?: GscRow[] }>(url, accessToken, { ...rest, ...(type && type !== "web" ? { type } : {}), rowLimit: q.rowLimit ?? 1000, dataState: "final" }, fetchFn);
  return out.rows ?? [];
}

export interface GscSitemap { path: string; lastSubmitted?: string; lastDownloaded?: string; isPending?: boolean; isSitemapsIndex?: boolean; errors?: string; warnings?: string; contents?: { type: string; submitted?: string; indexed?: string }[] }

/** Sitemaps submitted for a property (status and submitted/indexed counts). An empty list means none submitted, not zero pages. */
export async function gscSitemaps(accessToken: string, siteUrl: string, fetchFn: FetchFn = fetch): Promise<GscSitemap[]> {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps`;
  const res = await fetchFn(url, { headers: { authorization: `Bearer ${accessToken}` } });
  if (res.status === 401) throw new GoogleAuthError("unauthorized", "access token rejected");
  if (res.status === 403) throw new GoogleAuthError("forbidden", "no access to this property");
  if (!res.ok) throw new GoogleApiError(res.status, `google api ${res.status}`);
  return ((await res.json()) as { sitemap?: GscSitemap[] }).sitemap ?? [];
}

export interface Ga4Report { dimensionHeaders: { name: string }[]; metricHeaders: { name: string }[]; rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] }
export interface Ga4Query { startDate: string; endDate: string; dimensions: string[]; metrics: string[]; limit?: number }

export async function ga4RunReport(accessToken: string, propertyId: string, q: Ga4Query, fetchFn: FetchFn = fetch): Promise<Ga4Report> {
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`;
  return apiPost<Ga4Report>(url, accessToken, {
    dateRanges: [{ startDate: q.startDate, endDate: q.endDate }],
    dimensions: q.dimensions.map((name) => ({ name })),
    metrics: q.metrics.map((name) => ({ name })),
    limit: q.limit ?? 10000,
  }, fetchFn);
}

export interface UrlInspection {
  verdict?: string;            // PASS | PARTIAL | FAIL | NEUTRAL | VERDICT_UNSPECIFIED
  coverageState?: string;      // e.g. "Submitted and indexed", "Crawled - currently not indexed"
  indexingState?: string;
  robotsTxtState?: string;
  pageFetchState?: string;
  lastCrawlTime?: string;
  googleCanonical?: string;
  userCanonical?: string;
  /** Rich results detected on the page (from richResultsResult, set by urlInspect). */
  richResults?: RichResultsResult;
}

export interface RichResultsResult { verdict?: string; detectedItems?: { richResultType?: string; items?: { name?: string; issues?: { issueMessage?: string; severity?: string }[] }[] }[] }

/**
 * URL Inspection: index status and Google's stated reason for one URL in a verified property.
 * Returns null when Google reports no inspection result. Quota errors surface as GoogleApiError(429).
 */
export async function urlInspect(accessToken: string, siteUrl: string, inspectionUrl: string, fetchFn: FetchFn = fetch): Promise<UrlInspection | null> {
  const out = await apiPost<{ inspectionResult?: { indexStatusResult?: UrlInspection; richResultsResult?: RichResultsResult } }>(
    "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", accessToken, { inspectionUrl, siteUrl }, fetchFn);
  const idx = out.inspectionResult?.indexStatusResult;
  if (!idx) return null;
  return { ...idx, richResults: out.inspectionResult?.richResultsResult };
}
