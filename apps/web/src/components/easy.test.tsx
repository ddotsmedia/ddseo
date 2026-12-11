import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/rendering", useRouter: () => ({ refresh() {}, push() {} }) }));

import { ModuleTabs } from "./nav";
import { InfoTip } from "./info-tip";
import { Skeleton } from "./skeleton";
import { tabGroups } from "@/lib/nav-config";
import { GUIDE } from "@/lib/guide-content";
import en from "../../messages/en.json";
import ar from "../../messages/ar.json";

describe("easy mode UI pieces", () => {
  it("Simple mode hides the secondary module tabs; Expert shows them", () => {
    expect(renderToString(<ModuleTabs groups={tabGroups("en")} locale="en" hidden />)).toBe("");
    expect(renderToString(<ModuleTabs groups={tabGroups("en")} locale="en" />)).toContain('data-testid="module-tabs"');
  });
  it("InfoTip puts one sentence in an accessible tooltip", () => {
    const html = renderToString(<InfoTip text="How many pages." label="Help" />);
    expect(html).toContain('role="tooltip"'); expect(html).toContain("How many pages."); expect(html).toContain('tabindex="0"');
  });
  it("Skeleton announces loading to screen readers", () => {
    const html = renderToString(<Skeleton label="Loading content" />);
    expect(html).toContain('role="status"'); expect(html).toContain("skeleton");
  });
  it("every guide section exists in both languages with unique ids", () => {
    expect(new Set(GUIDE.map((g) => g.id)).size).toBe(GUIDE.length);
    for (const g of GUIDE) { expect(g.title.en && /[؀-ۿ]/.test(g.title.ar)).toBeTruthy(); expect(g.body.en.length).toBe(g.body.ar.length); }
  });
  it("easy messages are complete in Arabic and keep placeholders", () => {
    for (const [k, v] of Object.entries(en.easy)) {
      const a = (ar.easy as Record<string, string>)[k]!;
      expect(a, k).toBeTruthy();
      expect((v.match(/\{\w+\}/g) ?? []).sort(), k).toEqual((a.match(/\{\w+\}/g) ?? []).sort());
    }
  });
});
