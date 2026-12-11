import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

let mockPath = "/ar/backlinks";
vi.mock("next/navigation", () => ({ usePathname: () => mockPath }));

import { ModuleTabs, SideNav } from "./nav";
import { tabGroups } from "@/lib/nav-config";
import { MODULES } from "@/lib/modules";

describe("sidebar + module tabs (RUN.md 2W)", () => {
  it("SideNav renders grouped links, marks the active one, keeps admin external", () => {
    mockPath = "/en/keywords";
    const html = renderToString(<SideNav locale="en" groups={[{ items: [{ href: "/en", label: "Overview" }] }, { title: "Modules", items: [{ href: "/en/keywords", label: "SEO" }] }, { title: "Admin", items: [{ href: "https://admin.example/en/admin", label: "Admin panel", external: true }] }]} />);
    expect(html).toContain('href="/en/keywords"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).not.toMatch(/href="https:\/\/admin\.example[^>]*aria-current/);
  });
  it("tabs show for every sub-page of a module, in both locales, and not elsewhere", () => {
    for (const l of ["en", "ar"]) {
      mockPath = `${l === "ar" ? "/ar" : ""}/dashboard/rendering`;
      const html = renderToString(<ModuleTabs groups={tabGroups(l)} locale={l} />);
      for (const h of ["/site-health", "/rendering", "/logs", "/changes"]) expect(html).toContain(`href="${l === "ar" ? "/ar" : ""}/dashboard${h}"`);
      mockPath = `${l === "ar" ? "/ar" : ""}/dashboard/actions`;
      expect(renderToString(<ModuleTabs groups={tabGroups(l)} locale={l} />)).toBe("");
    }
  });
  it("every tab path is unique and every built module has a page link", () => {
    const hrefs = tabGroups("en").flatMap((g) => g.tabs.map((t) => t.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(tabGroups("ar").flatMap((g) => g.tabs.map((t) => t.label)).every((x) => x.length > 0)).toBe(true);
    expect(MODULES.filter((m) => m.href).length).toBeGreaterThanOrEqual(8);
  });
});

/** WCAG AA (4.5:1) for the documented colour pairs in docs/DESIGN.md. */
const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
describe("theme contrast AA", () => {
  const pairs: [string, string, string][] = [
    ["white on teal button", "#ffffff", "#0f766e"], ["ink on ground", "#0b1b3f", "#f5f7fb"], ["muted on ground", "#475569", "#f5f7fb"], ["muted on white", "#475569", "#ffffff"],
    ["on-dark on ink", "#cbd5e1", "#0b1b3f"], ["on-dark-muted on ink", "#94a3b8", "#0b1b3f"], ["teal on ink (active nav)", "#2dd4bf", "#0b1b3f"], ["ink on bright teal button", "#0b1b3f", "#2dd4bf"],
    ["critical", "#b91c1c", "#fef2f2"], ["high", "#9a3412", "#ffedd5"], ["medium", "#a16207", "#fefce8"], ["pass", "#065f46", "#d1fae5"], ["fail", "#991b1b", "#fee2e2"], ["needs connection", "#92400e", "#fef3c7"], ["neutral chip", "#475569", "#f1f5f9"], ["teal text on tint", "#0f766e", "#f0fdfa"],
  ];
  for (const [n, fg, bg] of pairs) it(n, () => expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5));
});
