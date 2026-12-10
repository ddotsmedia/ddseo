import { describe, it, expect } from "vitest";
import { createWordPressDraft, WordPressError } from "./wordpress.js";

const site = { siteUrl: "https://blog.example.com/", username: "editor", appPassword: "abcd efgh ijkl" };
describe("WordPress draft push", () => {
  it("always posts status=draft (never publishes), uses basic auth, and returns the edit link", async () => {
    let sent: { url: string; body: any; auth: string | null } | null = null;
    const f = (async (u: string, init: RequestInit) => { sent = { url: u, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") }; return new Response(JSON.stringify({ id: 42, status: "draft" }), { status: 201 }); }) as unknown as typeof fetch;
    const r = await createWordPressDraft(site, { title: "T", html: "<p>x</p>", ...({ status: "publish" } as object) }, f);
    expect(sent!.body.status).toBe("draft"); expect(sent!.url).toBe("https://blog.example.com/wp-json/wp/v2/posts");
    expect(sent!.auth).toBe("Basic " + Buffer.from("editor:abcd efgh ijkl").toString("base64"));
    expect(r).toEqual({ id: 42, editUrl: "https://blog.example.com/wp-admin/post.php?post=42&action=edit" });
  });
  it("refuses non-HTTPS sites, maps auth errors, and fails if WordPress did not keep it as a draft", async () => {
    const res = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    await expect(createWordPressDraft({ ...site, siteUrl: "http://blog.example.com" }, { title: "t", html: "h" }, res(201))).rejects.toMatchObject({ reason: "bad_site" });
    await expect(createWordPressDraft(site, { title: "t", html: "h" }, res(401))).rejects.toMatchObject({ reason: "unauthorized" });
    await expect(createWordPressDraft(site, { title: "t", html: "h" }, res(403))).rejects.toMatchObject({ reason: "forbidden" });
    await expect(createWordPressDraft(site, { title: "t", html: "h" }, res(201, { id: 1, status: "publish" }))).rejects.toBeInstanceOf(WordPressError);
    await expect(createWordPressDraft(site, { title: "t", html: "h" }, (async () => { throw new Error("net"); }) as unknown as typeof fetch)).rejects.toMatchObject({ reason: "unavailable" });
  });
});
