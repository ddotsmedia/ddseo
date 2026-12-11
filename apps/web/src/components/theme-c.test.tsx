import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

let mockPath = "/en/dashboard/actions";
vi.mock("next/navigation", () => ({ usePathname: () => mockPath }));

import { BottomNav } from "./bottom-nav";
import { EmptyNext } from "./empty-next";
import { PrintButton } from "./print-button";

const items = [{ href: "/", label: "Today" }, { href: "/site-health", label: "Health" }, { href: "/actions", label: "Actions" }, { href: "/reports", label: "Reports" }];

describe("Theme C: mobile bottom nav", () => {
  it("shows four links and a search button (five items), marks the current page", () => {
    mockPath = "/dashboard/actions";
    const html = renderToString(<BottomNav locale="en" items={items} searchLabel="Search" label="Main" />);
    expect(html.match(/<a /g)).toHaveLength(4);
    expect(html).toContain("<button");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain('href="/dashboard/actions"');
  });
  it("uses the Arabic prefix in Arabic", () => {
    mockPath = "/ar/dashboard/reports";
    const html = renderToString(<BottomNav locale="ar" items={items} searchLabel="بحث" label="رئيسي" />);
    expect(html).toContain('href="/ar/dashboard/reports"');
    expect(html).toContain('aria-current="page"');
  });
});

describe("Theme C: next-step empty state and print", () => {
  it("empty state gives a title, a body and one CTA link", () => {
    const html = renderToString(<EmptyNext title="No keywords yet" body="Add keywords." cta="Add keywords" href="/en/dashboard/keyword-lists" />);
    expect(html).toContain('data-testid="empty-next"');
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('href="/en/dashboard/keyword-lists"');
  });
  it("print button is marked no-print so it never appears on paper", () => {
    const html = renderToString(<PrintButton label="Save as PDF" />);
    expect(html).toContain("no-print");
    expect(html).toContain("Save as PDF");
  });
});
