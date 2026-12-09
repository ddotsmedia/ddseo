import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/** Fixture site with one known instance of each audit issue. Test use only. */
export async function startFixtureSite(): Promise<{ origin: string; close: () => Promise<void>; server: Server; override: (path: string, html: string) => void }> {
  let origin = "";
  const page = (o: { title?: string | null; h1?: string[]; canonical?: string; robots?: string; head?: string; body?: string }) =>
    `<!doctype html><html><head>${o.title === null ? "" : `<title>${o.title ?? "Page"}</title>`}` +
    `${o.canonical ? `<link rel="canonical" href="${o.canonical}">` : ""}${o.robots ? `<meta name="robots" content="${o.robots}">` : ""}${o.head ?? ""}</head>` +
    `<body>${(o.h1 ?? ["Heading"]).map((h) => `<h1>${h}</h1>`).join("")}${o.body ?? ""}</body></html>`;
  const routes: Record<string, () => [number, Record<string, string>, string]> = {
    "/robots.txt": () => [200, { "content-type": "text/plain" }, `User-agent: *\nDisallow: /private\nSitemap: ${origin}/sitemap.xml\n`],
    "/sitemap.xml": () => [200, { "content-type": "application/xml" }, `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${["/", "/about", "/noindex", "/orphan"].map((p) => `<url><loc>${origin}${p}</loc></url>`).join("")}</urlset>`],
    "/": () => [200, {}, page({ title: "Home", canonical: `${origin}/`, body: ["/about", "/blog/post-1", "/blog/post-2", "/old", "/missing", "/dup-a", "/dup-b", "/no-h1", "/no-title", "/bad-schema", "/en", "/private", "/noindex", "https://example.com/external"].map((h) => `<a href="${h}">${h}</a>`).join("") + `<a href="/nofollowed" rel="nofollow">x</a>` })],
    "/about": () => [200, {}, page({ title: "About", canonical: `${origin}/about` })],
    "/blog/post-1": () => [200, {}, page({ title: "Post 1" })],
    "/blog/post-2": () => [200, {}, page({ title: "Post 2", canonical: `${origin}/missing` })],
    "/old": () => [301, { location: "/older" }, ""],
    "/older": () => [301, { location: "/about" }, ""],
    "/dup-a": () => [200, {}, page({ title: "Duplicate", canonical: `${origin}/dup-a` })],
    "/dup-b": () => [200, {}, page({ title: "Duplicate", canonical: `${origin}/dup-b` })],
    "/no-h1": () => [200, {}, page({ title: "No H1", h1: [], canonical: `${origin}/no-h1` })],
    "/no-title": () => [200, {}, page({ title: null, canonical: `${origin}/no-title` })],
    "/bad-schema": () => [200, {}, page({ title: "Bad schema", canonical: `${origin}/bad-schema`, head: `<script type="application/ld+json">{"@type": "Organization",}</script>` })],
    "/en": () => [200, {}, page({ title: "English", canonical: `${origin}/en`, head: `<link rel="alternate" hreflang="ar" href="${origin}/ar"><link rel="alternate" hreflang="en" href="${origin}/en">`, body: `<a href="/ar">ar</a>` })],
    "/ar": () => [200, {}, page({ title: "عربي", canonical: `${origin}/ar` })],
    "/noindex": () => [200, {}, page({ title: "Hidden", robots: "noindex, follow", canonical: `${origin}/noindex` })],
    "/orphan": () => [200, {}, page({ title: "Orphan", canonical: `${origin}/orphan` })],
    // Separate start page so the temporary-redirect history test does not disturb the main fixture expectations.
    "/hop-start": () => [200, {}, page({ title: "Hop start", canonical: `${origin}/hop-start`, body: `<a href="/hop">hop</a>` })],
    "/hop": () => [302, { location: "/about" }, ""],
    "/private": () => [200, {}, page({ title: "Private" })],
    "/to-metadata": () => [302, { location: "http://169.254.169.254/latest/meta-data/" }, ""],
    "/to-private": () => [302, { location: "http://10.0.0.5/admin" }, ""],
  };
  const overrides = new Map<string, string>();
  const server = createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0]!;
    if (path === "/big") { res.writeHead(200, { "content-type": "text/html" }); const chunk = "x".repeat(1024 * 1024); for (let i = 0; i < 7; i++) res.write(chunk); return res.end(); }
    if (path === "/slow") { setTimeout(() => { res.writeHead(200, { "content-type": "text/html" }); res.end("late"); }, 3000); return; }
    if (overrides.has(path)) { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(overrides.get(path)); }
    const r = routes[path];
    if (!r) { res.writeHead(404, { "content-type": "text/html" }); return res.end(page({ title: "Not found" })); }
    const [code, headers, body] = r();
    res.writeHead(code, { "content-type": "text/html; charset=utf-8", ...headers });
    res.end(body);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { origin, server, override: (p, html) => overrides.set(p, html), close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}
