/** IndexNow ping (Bing, Yandex, etc.). Sent only for URLs of the verified host, only after a fix is verified by re-crawl. */
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/IndexNow";

export interface IndexNowResult { status: "ok" | "refused" | "failed"; httpStatus: number | null; submitted: number }

export async function pingIndexNow(
  fetchFn: typeof fetch,
  opts: { host: string; key: string; keyLocation?: string; urls: string[] },
): Promise<IndexNowResult> {
  if (!/^[a-zA-Z0-9-]{8,128}$/.test(opts.key)) return { status: "refused", httpStatus: null, submitted: 0 };
  const urls = [...new Set(opts.urls)].filter((u) => { try { return new URL(u).host === opts.host; } catch { return false; } }).slice(0, 10_000);
  if (urls.length === 0) return { status: "refused", httpStatus: null, submitted: 0 };
  try {
    const res = await fetchFn(INDEXNOW_ENDPOINT, {
      method: "POST", headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host: opts.host, key: opts.key, ...(opts.keyLocation ? { keyLocation: opts.keyLocation } : {}), urlList: urls }),
    });
    // 200/202 accepted; anything else is a failure and is never reported as submitted.
    return res.status === 200 || res.status === 202 ? { status: "ok", httpStatus: res.status, submitted: urls.length } : { status: "failed", httpStatus: res.status, submitted: 0 };
  } catch {
    return { status: "failed", httpStatus: null, submitted: 0 };
  }
}
