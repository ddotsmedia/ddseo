import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }), usePathname: () => "/" }));

import { ClientAuditView } from "./c4a";

const audit = {
  steps: [
    { key: "crawl", status: "issues" as const, issueCount: 1, top: [{ severity: "high", count: 3, title: "Pages return 4xx or 5xx", fix: "Redirect or fix" }], fix: "Redirect or fix" },
    { key: "speed", status: "no_data" as const, issueCount: 0, top: [], fix: null },
    { key: "titles", status: "ok" as const, issueCount: 0, top: [], fix: null },
    { key: "content", status: "no_data" as const, issueCount: 0, top: [], fix: null },
    { key: "links", status: "no_data" as const, issueCount: 0, top: [], fix: null },
    { key: "plan", status: "issues" as const, issueCount: 1, top: [], fix: "Redirect or fix" },
  ],
  plan: [],
};

describe("C4a client audit view (S10)", () => {
  it("renders six steps in order; unmeasured steps say no data, never zero", () => {
    const html = renderToString(<ClientAuditView locale="en" audit={audit} />);
    expect(html.match(/data-testid="audit-step"/g)?.length).toBe(6);
    expect(html).toContain("1 Crawl");
    expect(html).toContain("No data yet (not measured, not zero)");
    expect(html).toContain("No issues found");
    expect(html).not.toMatch(/score/i);
  });
  it("renders Arabic labels with the same six steps", () => {
    const html = renderToString(<ClientAuditView locale="ar" audit={audit} />);
    expect(html.match(/data-testid="audit-step"/g)?.length).toBe(6);
    expect(html).toContain("6 خطة العمل");
  });
});
