import { describe, expect, it } from "vitest";
import { isAdminHost, shouldShowOnboarding } from "./onboarding-gate";

describe("shouldShowOnboarding", () => {
  const normal = { ownerWorkspace: false, projects: 0 };
  it("true for a normal empty workspace", () => {
    expect(shouldShowOnboarding(normal, "app.ddseoddseo.com", "admin.ddseoddseo.com")).toBe(true);
    expect(shouldShowOnboarding({ projects: 0 }, "localhost:3010")).toBe(true);
  });
  it("false for the owner workspace (even with zero projects)", () => {
    expect(shouldShowOnboarding({ ownerWorkspace: true, projects: 0 }, "localhost:3010")).toBe(false);
  });
  it("false on the admin host", () => {
    expect(shouldShowOnboarding(normal, "Admin.DDSEOddseo.com:443", "admin.ddseoddseo.com")).toBe(false);
    expect(isAdminHost("admin.ddseoddseo.com", "admin.ddseoddseo.com")).toBe(true);
    expect(isAdminHost("localhost:3010", undefined)).toBe(false);
  });
  it("false once the workspace has a project", () => {
    expect(shouldShowOnboarding({ ownerWorkspace: false, projects: 1 }, "localhost:3010")).toBe(false);
  });
});
