import { describe, it, expect } from "vitest";
import { externalOutlinks, checkExternalLinks } from "./external.js";
import type { PageRecord } from "./types.js";

const page = (url: string, outlinks: string[]) => ({ url, outlinks } as PageRecord);

describe("external link checks", () => {
  it("lists only outlinks outside the crawl scope", () => {
    const pages = [page("https://x.com/a", ["https://x.com/b", "https://other.org/z", "https://www.x.com/c"])];
    expect(externalOutlinks(pages, "https://x.com/")).toEqual(["https://other.org/z"]);
  });

  it("records statuses and treats a failed check as unknown (null), not broken", async () => {
    const status = await checkExternalLinks(["https://ok.org", "https://gone.org", "https://down.org"], async (u) => {
      if (u.includes("ok")) return 200;
      if (u.includes("gone")) return 404;
      throw new Error("timeout");
    }, 2);
    expect(status.get("https://ok.org")).toBe(200);
    expect(status.get("https://gone.org")).toBe(404);
    expect(status.get("https://down.org")).toBeNull();
  });
});
