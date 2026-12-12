import { hostOf } from "./admin-host";

/** Onboarding gate (pure, shared by server and client). The three-question wizard is only for a new customer workspace: never the owner workspace, never the admin host. */
export type GateWorkspace = { ownerWorkspace?: boolean; projects: number };

/** True when the admin panel host serves this request (ADMIN_HOST set and equal to the request host). */
export function isAdminHost(rawHost: string | null | undefined, adminHost: string | null | undefined): boolean {
  const ah = hostOf(adminHost);
  return ah !== "" && hostOf(rawHost) === ah;
}

/** Show the onboarding wizard only when NOT the owner workspace, NOT the admin host and the workspace has zero projects. */
export function shouldShowOnboarding(ws: GateWorkspace, rawHost: string | null | undefined, adminHost?: string | null): boolean {
  return ws.ownerWorkspace !== true && !isAdminHost(rawHost, adminHost) && ws.projects === 0;
}
