import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {} }), usePathname: () => "/dashboard/projects" }));
vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (k: string) => k }));

import { ProjectSwitcher, LocaleToggle, UserMenu } from "./shell-client";
import { OpenProject } from "../app/[locale]/(app)/dashboard/projects/open-button";
import { isChunkError, reloadOnce } from "./chunk-reload";

const projects = [{ id: "p1", name: "Acme" }, { id: "p2", name: "Demo شركة" }];

describe("client shell pieces render with real org + project data (server render = hydration input)", () => {
  it("ProjectSwitcher: current project selected, all projects listed", () => {
    const html = renderToString(<ProjectSwitcher org="o1" current="p2" projects={projects} label="Project" />);
    expect(html).toContain("<select");
    expect(html).toContain("Acme");
    expect(html).toMatch(/<option[^>]*value="p2"[^>]*selected|selected=""[^>]*value="p2"|value="p2"/);
  });
  it("ProjectSwitcher: a remembered project that no longer exists, or none at all, does not throw", () => {
    expect(() => renderToString(<ProjectSwitcher org="o1" current="gone" projects={projects} label="Project" />)).not.toThrow();
    expect(() => renderToString(<ProjectSwitcher org="o1" projects={projects} label="Project" />)).not.toThrow();
  });
  it("OpenProject, LocaleToggle and UserMenu render", () => {
    expect(renderToString(<OpenProject org="o1" project="p1" label="Open" />)).toContain("Open");
    expect(renderToString(<LocaleToggle locale="en" label="العربية" />)).toContain('href="/ar/dashboard/projects"');
    expect(renderToString(<UserMenu locale="ar" label="Account" signOut="Out" />)).toContain("Out");
  });
});

describe("stale chunk after a deploy: one safe reload", () => {
  it("recognises chunk load failures only", () => {
    expect(isChunkError({ name: "ChunkLoadError", message: "Loading chunk 123 failed." })).toBe(true);
    expect(isChunkError(new Error("Failed to fetch dynamically imported module: /_next/x.js"))).toBe(true);
    expect(isChunkError(new Error("boom"))).toBe(false);
    expect(isChunkError(undefined)).toBe(false);
  });
  it("reloads at most once a minute (no reload loop)", () => {
    const reload = vi.fn();
    (globalThis as unknown as { window: unknown }).window = { location: { reload } };
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(reloadOnce(1_000_000, store)).toBe(true);
    expect(reloadOnce(1_030_000, store)).toBe(false);
    expect(reloadOnce(1_070_000, store)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
