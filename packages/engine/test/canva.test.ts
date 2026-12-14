import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CanvaAuth, CanvaClient, CanvaError, MemoryTokenStore, authorizeUrl, checkMapping, pkcePair } from "../src/canva.js";
import { fakeCanva } from "./canva-fake.js";

const noSleep = async () => {};

describe("Canva OAuth (documented contract)", () => {
  it("builds a PKCE S256 authorisation URL with the scopes Story Studio needs", () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier.length).toBeLessThanOrEqual(128);
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    const u = new URL(authorizeUrl({ clientId: "cid", redirectUri: "https://studio.example/canva/callback", challenge, state: "s1" }));
    expect(u.origin + u.pathname).toBe("https://www.canva.com/api/oauth/authorize");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("scope")).toContain("brandtemplate:content:read");
    expect(u.searchParams.get("scope")).toContain("asset:write");
  });

  it("refreshes an expiring token with Basic auth and stores the new single-use refresh token", async () => {
    const calls: Array<{ headers: Headers; body: string }> = [];
    const f = (async (_u: string, init: RequestInit) => {
      calls.push({ headers: new Headers(init.headers), body: String(init.body) });
      return new Response(JSON.stringify({ access_token: "new-access", refresh_token: "new-refresh", expires_in: 14400 }), { status: 200 });
    }) as unknown as typeof fetch;
    const store = new MemoryTokenStore({ accessToken: "old", refreshToken: "old-refresh", expiresAt: 1000 });
    const auth = new CanvaAuth({ clientId: "cid", clientSecret: "secret", store, fetch: f, now: () => 990 });
    expect(await auth.accessToken()).toBe("new-access");
    expect(calls[0]!.headers.get("authorization")).toBe(`Basic ${Buffer.from("cid:secret").toString("base64")}`);
    expect(calls[0]!.body).toContain("grant_type=refresh_token");
    expect(calls[0]!.body).toContain("refresh_token=old-refresh");
    expect((await store.load())!.refreshToken).toBe("new-refresh");
  });

  it("says plainly when an association has not connected Canva", async () => {
    const auth = new CanvaAuth({ clientId: "c", clientSecret: "s", store: new MemoryTokenStore() });
    await expect(auth.accessToken()).rejects.toMatchObject({ code: "not_connected" });
  });
});

describe("Canva client against a fake of the documented API (not a real Canva account)", () => {
  const dataset = { VIDEO: { type: "image" as const }, HEADLINE: { type: "text" as const }, CTA: { type: "text" as const } };

  it("uploads, autofills and exports through the asynchronous job flow", async () => {
    const dir = await mkdtemp(join(tmpdir(), "canva-"));
    const file = join(dir, "film.mp4");
    await writeFile(file, Buffer.from("not really a film"));
    const fake = fakeCanva({ dataset, exportBytes: async () => new Uint8Array([1, 2, 3]) });
    const c = new CanvaClient({ token: async () => "tok", fetch: fake.fetch, sleep: noSleep });

    expect(await c.getBrandTemplateDataset("TPL1")).toEqual(dataset);
    const asset = await c.uploadAsset(file, "story-x-v1");
    expect(asset.type).toBe("video");
    const up = fake.log.find((l) => l.path.endsWith("/asset-uploads"))!;
    expect(up.headers["content-type"]).toBe("application/octet-stream");
    expect(JSON.parse(up.headers["asset-upload-metadata"]!).name_base64).toBe(Buffer.from("story-x-v1").toString("base64"));

    const design = await c.autofill("TPL1", { VIDEO: { type: "video", asset_id: asset.id }, HEADLINE: { type: "text", text: "Hello" } }, "Story");
    const af = fake.log.find((l) => l.path.endsWith("/autofills") && l.method === "POST")!;
    expect(af.body).toMatchObject({ type: "create_from_brand_template", brand_template_id: "TPL1", data: { VIDEO: { type: "video", asset_id: asset.id } } });
    expect(design.editUrl).toMatch(/canva\.com\/design\/.+\/edit/);

    const urls = await c.export(design.id, { type: "mp4", quality: "horizontal_1080p" });
    const ex = fake.log.find((l) => l.path.endsWith("/exports") && l.method === "POST")!;
    expect(ex.body).toEqual({ design_id: design.id, format: { type: "mp4", quality: "horizontal_1080p" } });
    await c.download(urls[0]!, join(dir, "out.mp4"));
    expect([...(await readFile(join(dir, "out.mp4")))]).toEqual([1, 2, 3]);
    // The pre-signed export URL must not receive our bearer token.
    expect(fake.log.find((l) => l.path === "/file-1")!.headers.authorization).toBeUndefined();
  });

  it("creates a NEW design from an existing design (never update_design) and exports chosen pages", async () => {
    const fake = fakeCanva({ dataset });
    const c = new CanvaClient({ token: async () => "tok", fetch: fake.fetch, sleep: noSleep, protectedIds: new Set(["DVARIANT"]) });
    expect(await c.getDesignDataset("DVARIANT")).toEqual(dataset);
    expect(fake.log.at(-1)!.path).toBe("/rest/v1/designs/DVARIANT/dataset");
    const d = await c.autofill({ designId: "DVARIANT" }, { HEADLINE: { type: "text", text: "Hi" } }, "Story v2");
    const af = fake.log.find((l) => l.path.endsWith("/autofills") && l.method === "POST")!;
    expect(af.body).toEqual({ type: "create_from_design", design_id: "DVARIANT", title: "Story v2", data: { HEADLINE: { type: "text", text: "Hi" } } });
    expect(d.id).not.toBe("DVARIANT");
    expect(fake.log.some((l) => JSON.stringify(l.body ?? "").includes("update_design"))).toBe(false);
    const urls = await c.export(d.id, { type: "png", pages: [1, 2, 4] });
    expect(urls).toHaveLength(3);
  });

  it("waits and retries after a 429", async () => {
    const fake = fakeCanva({ dataset, rateLimitFirst: true });
    const waits: number[] = [];
    const c = new CanvaClient({ token: async () => "tok", fetch: fake.fetch, sleep: async (ms) => void waits.push(ms) });
    await c.getBrandTemplateDataset("TPL1");
    expect(waits[0]).toBe(1000);
  });

  it("surfaces a failed export job with Canva's reason instead of pretending", async () => {
    const fake = fakeCanva({ dataset, exportError: { code: "license_required", message: "User doesn't have the required license" } });
    const c = new CanvaClient({ token: async () => "tok", fetch: fake.fetch, sleep: noSleep });
    const err = await c.export("D1", { type: "mp4", quality: "horizontal_1080p" }).catch((e) => e);
    expect(err).toBeInstanceOf(CanvaError);
    expect(err.code).toBe("license_required");
  });

  it("checks an association's field mapping against the live template before uploading anything", () => {
    expect(checkMapping({ film: "VIDEO", title: "HEADLINE" }, dataset, ["film"])).toEqual([]);
    const p = checkMapping({ film: "HEADLINE", title: "MISSING", colour: "X" }, dataset, ["film", "callToAction"]);
    expect(p.join(" ")).toMatch(/callToAction/);
    expect(p.join(" ")).toMatch(/"HEADLINE" is text, but film needs image/);
    expect(p.join(" ")).toMatch(/no field called "MISSING"/);
    expect(p.join(" ")).toMatch(/"colour" is not a field/);
  });
});
