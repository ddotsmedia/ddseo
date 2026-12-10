import { cookies } from "next/headers";

export type Mode = "simple" | "expert";
export const MODE_COOKIE = "ddseo_mode";

/** Simple (default for new users) or Expert, remembered in a cookie so server-rendered pages can hide jargon. */
export async function getMode(): Promise<Mode> {
  return (await cookies()).get(MODE_COOKIE)?.value === "expert" ? "expert" : "simple";
}
