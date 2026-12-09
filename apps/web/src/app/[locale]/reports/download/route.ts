import { cookies } from "next/headers";
import { CTX_COOKIE } from "@/lib/api";

const API_URL = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";

/** Proxies a frozen report to the browser with the session cookie and org scope the API needs. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const run = u.searchParams.get("run") ?? "";
  const fmt = u.searchParams.get("fmt") === "pdf" ? "pdf" : "html";
  const jar = await cookies();
  const org = (jar.get(CTX_COOKIE)?.value ?? "").split(":")[0];
  if (!/^[0-9a-f-]{36}$/i.test(run) || !org) return new Response("bad request", { status: 400 });
  const res = await fetch(`${API_URL}/api/crawl-runs/${run}/report?format=${fmt}`, {
    headers: { "x-org-id": org, cookie: jar.getAll().map((c) => `${c.name}=${c.value}`).join("; ") }, cache: "no-store",
  });
  if (!res.ok) return new Response("not available", { status: res.status });
  return new Response(res.body, { headers: { "content-type": res.headers.get("content-type") ?? "application/octet-stream", "content-disposition": res.headers.get("content-disposition") ?? "inline", "content-security-policy": res.headers.get("content-security-policy") ?? "" } });
}
