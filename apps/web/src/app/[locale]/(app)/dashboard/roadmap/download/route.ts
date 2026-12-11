import { cookies } from "next/headers";
import { CTX_COOKIE } from "@/lib/api";

const API_URL = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";
/** Proxies the technical checklist CSV with the session cookie and org scope the API needs. */
export async function GET() {
  const jar = await cookies();
  const [org, project] = (jar.get(CTX_COOKIE)?.value ?? "").split(":");
  if (!org || !project || !/^[0-9a-f-]{36}$/i.test(project)) return new Response("bad request", { status: 400 });
  const res = await fetch(`${API_URL}/api/projects/${project}/checklist?format=csv`, { headers: { "x-org-id": org, cookie: jar.getAll().map((c) => `${c.name}=${c.value}`).join("; ") }, cache: "no-store" });
  if (!res.ok) return new Response("not available", { status: res.status });
  return new Response(res.body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="ddseo-technical-checklist.csv"', "x-content-type-options": "nosniff" } });
}
