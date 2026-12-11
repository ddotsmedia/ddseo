import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");
const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";

const nextConfig: NextConfig = {
  // Docker sets NEXT_OUTPUT=standalone (Linux). Off by default: Windows cannot create the symlinks standalone needs.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // Monorepo root so standalone tracing includes workspace packages.
  outputFileTracingRoot: path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."),
  poweredByHeader: false,
  // Optional separate build dir (local verification next to a running dev server); unset = .next.
  distDir: process.env.NEXT_DIST_DIR || undefined,
  // Same-origin API access so the session cookie is set on the web origin.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/api/:path*` }];
  },
};

export default withNextIntl(nextConfig);
