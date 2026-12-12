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
    ["on-primary on primary button", "#04342c", "#10b981"], ["white on accent (toast)", "#ffffff", "#0f766e"], ["ink on ground", "#0e3b36", "#f4f8f7"], ["muted on ground", "#4b6360", "#f4f8f7"], ["muted on white", "#4b6360", "#ffffff"],
    ["accent link on ground", "#0f766e", "#f4f8f7"], ["ink on white card", "#0e3b36", "#ffffff"],
    ["on-dark on heading band", "#d5efe9", "#0e5e55"], ["on-dark-muted on heading band", "#a7d8cb", "#0e5e55"], ["on-band on active nav", "#e6fffa", "#0e5e55"], ["ink on bright btn-on-dark", "#0e3b36", "#92e2c4"],
    ["critical", "#b91c1c", "#fef2f2"], ["high", "#9a3412", "#ffedd5"], ["medium", "#a16207", "#fefce8"], ["pass", "#065f46", "#d1fae5"], ["fail", "#991b1b", "#fee2e2"], ["needs connection", "#92400e", "#fef3c7"], ["warning text", "#7a4b0e", "#faeeda"], ["neutral chip", "#4b6360", "#f1f5f9"], ["teal text on tint", "#0f766e", "#e8f7f2"], ["danger text on card", "#a32d2d", "#ffffff"], ["danger text on danger tint", "#a32d2d", "#fbeaea"], ["warn text on warn tint", "#7a4b0e", "#faeeda"], ["muted on accent tint", "#4b6360", "#e8f7f2"],
  ];
  for (const [n, fg, bg] of pairs) it(n, () => expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5));
});
