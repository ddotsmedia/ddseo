import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { existsSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/quick-wins", useRouter: () => ({ refresh() {}, push() {} }), useSearchParams: () => new URLSearchParams("") }));

import { TeamManager, AgencyManager } from "./p1-team";
import { HelpLink, OrgSwitcher } from "./p1-misc";
import { WorkflowHome } from "./workflow-home";
import { ChecklistWidget } from "./checklist-widget";
import { GUIDE, HELP_FOR } from "@/lib/guide-content";
import { WORKFLOW } from "@/lib/workflow";
import { ASSISTANT_TEXT, TRUST_TICKS, prefillSite } from "@/lib/prefill";
import { DEMO } from "@/lib/demo-content";
import { PUBLIC } from "@/lib/public-routes";
import { PUBLIC_PATHS } from "@/lib/seo";
import { tabGroups } from "@/lib/nav-config";

const appDir = join(__dirname, "../app/[locale]/(app)/dashboard");
const exists = (href: string) => href === "/" || existsSync(join(appDir, ...href.split("/").filter(Boolean), "page.tsx"));

describe("plan 2S UI", () => {
  it("Find / Write / Fix / Prove: four steps, every link is an existing page, en and ar", () => {
    expect(WORKFLOW.map((w) => w.id)).toEqual(["find", "write", "fix", "prove"]);
    for (const w of WORKFLOW) for (const l of w.links) { expect(exists(l.href), l.href).toBe(true); expect(/[؀-ۿ]/.test(l.label.ar)).toBe(true); }
    const html = renderToString(<WorkflowHome locale="ar" />);
    expect(html).toContain('data-testid="workflow-home"'); expect(html).toContain('href="/ar/dashboard/quick-wins"'); expect(html).toContain("اكتشف");
  });
  it("help links point to guide sections that exist; every tab and nav page added in P1 exists", () => {
    const ids = new Set(GUIDE.map((g) => g.id));
    for (const [path, id] of Object.entries(HELP_FOR)) { expect(ids.has(id), `${path} -> ${id}`).toBe(true); if (path !== "/findings") expect(exists(path), path).toBe(true); }   // /findings/<id> is a dynamic route
    
    for (const g of GUIDE) expect(g.body.en.length).toBe(g.body.ar.length);
    expect(renderToString(<HelpLink locale="en" label="Help" />)).toContain('href="/dashboard/guide#quick-wins"');
    for (const g of tabGroups("en")) for (const t of g.tabs) expect(exists(t.href), t.href).toBe(true);
    for (const p of ["/team", "/agency", "/quick-wins", "/merge-planner", "/brand-voice"]) expect(exists(p), p).toBe(true);
  });
  it("wizard: optional steps can be skipped, progress bar is exposed", () => {
    const labels = { title: "Get set up", done: "done", dismiss: "Hide", show: "Show", skip: "Skip", steps: Object.fromEntries(["site", "audit", "google", "keywords", "prompts", "team"].map((k) => [k, { label: k, href: `/${k}` }])) };
    const steps = [{ id: "site", done: true }, { id: "audit", done: true }, { id: "google", done: false }, { id: "keywords", done: false }, { id: "prompts", done: false }, { id: "team", done: false }];
    const html = renderToString(<ChecklistWidget locale="en" labels={labels} steps={steps} optional={["google", "team"]} />);
    expect(html).toContain('role="progressbar"'); expect(html.match(/>Skip</g)).toHaveLength(2); expect(html).toContain('href="/dashboard/team"');
  });
  it("team and agency screens: viewers get no controls, locked agency explains the licence", () => {
    const base = { you: { userId: "u1", role: "client_viewer" }, canManage: false, members: [{ userId: "u0", email: "o@x.com", name: null, role: "owner", isYou: false }, { userId: "u1", email: "v@x.com", name: null, role: "client_viewer", isYou: true }], invites: [{ id: "i", email: "p@x.com", role: "analyst", expiresAt: "2030-01-01T00:00:00Z", expired: false }] };
    const v = renderToString(<TeamManager org="o" locale="en" data={base} />);
    expect(v).not.toContain('data-testid="invite-form"'); expect(v).toContain("Only owners and admins can invite people"); expect(v).toContain("Leave");
    const o = renderToString(<TeamManager org="o" locale="ar" data={{ ...base, you: { userId: "u0", role: "owner" }, canManage: true }} />);
    expect(o).toContain('data-testid="invite-form"'); expect(o).toContain("المالك");
    const locked = renderToString(<AgencyManager org="o" locale="en" data={{ eligible: false, clientOf: null, max: 10, clients: [], brand: null, canManage: true }} />);
    expect(locked).toContain('data-testid="agency-locked"'); expect(locked).toContain("licence key");
    expect(renderToString(<AgencyManager org="o" locale="en" data={{ eligible: true, clientOf: null, max: 10, clients: [{ id: "c", orgId: "co", name: "Client One" }], brand: null, canManage: true }} />)).toContain("Client One");
  });
  it("workspace switcher only appears with two or more workspaces", () => {
    expect(renderToString(<OrgSwitcher orgs={[{ id: "a", name: "A" }]} label="Workspace" locale="en" />)).toBe("");
    expect(renderToString(<OrgSwitcher orgs={[{ id: "a", name: "A" }, { id: "b", name: "B" }]} current="a" label="Workspace" locale="en" />)).toContain('data-testid="org-switcher"');
  });
  it("free AI check pre-fill accepts only plain hosts; untested stays untested; trust ticks exist in both languages", () => {
    expect(prefillSite("https://www.Example.com/x")).toBe("example.com"); expect(prefillSite("javascript:alert(1)")).toBeNull(); expect(prefillSite("<img>.com")).toBeNull();
    expect(Object.keys(ASSISTANT_TEXT).sort()).toEqual(["mentions", "not_mentioned", "not_tested", "recommends"]);
    expect(TRUST_TICKS.map((t) => t.en)).toEqual(["Free · no card", "About a minute", "Results show their evidence"]); expect(TRUST_TICKS.every((t) => /[؀-ۿ]/.test(t.ar))).toBe(true);
  });
  it("public demo: reachable signed out, listed for SEO, assistant statuses are real labels", () => {
    expect(PUBLIC.test("/demo")).toBe(true); expect(PUBLIC.test("/accept-invite")).toBe(true); expect(PUBLIC_PATHS).toContain("/demo");
    expect(existsSync(join(__dirname, "../app/[locale]/(public)/demo/page.tsx"))).toBe(true);
    for (const a of DEMO.assistants) expect(ASSISTANT_TEXT[a.status]).toBeTruthy();
    expect(DEMO.assistants.map((a) => a.name)).toEqual(["ChatGPT", "Gemini", "Claude", "Perplexity", "Google AI Overviews"]);
  });
});
