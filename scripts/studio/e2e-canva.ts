/**
 * Canva integration end-to-end check against the RUNNING local app (local Supabase,
 * `next start`, the real worker), with Canva itself SIMULATED by a local stand-in
 * (fake-canva-server.ts) that serves real pages exported from the Canva Test account.
 *
 * Evidence category: "Simulated" for anything Canva does; "Verified through the running
 * Story Studio app" for the app's own behaviour (jobs, records, rules, pages, package).
 *
 * The same illustrative story is made for both fictional associations.
 *
 *   npx tsx scripts/studio/e2e-canva.ts
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { SupabaseCanvaTokenStore } from "@studio/core";
import { APP, api, deliver, stored, worker } from "./client.ts";
import { startFakeCanva } from "./fake-canva-server.ts";
import { admin, createDemoStory, DEMO_ASSOCIATIONS, DEMO_EDITOR, ensureAssociation, ensureEditor } from "./seed.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");

const FIX = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
const OUT = "/tmp/e2e-canva";
const sb = admin();
const results: { check: string; ok: boolean; detail?: string }[] = [];
async function check(name: string, fn: () => Promise<string | void>) {
  try {
    const d = await fn();
    results.push({ check: name, ok: true, ...(d ? { detail: d } : {}) });
    console.log("• PASS", name, d ?? "");
  } catch (e) {
    results.push({ check: name, ok: false, detail: String(e instanceof Error ? e.message : e) });
    console.log("• FAIL", name, e);
  }
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const fake = await startFakeCanva();
// Server-side settings for the worker only (never in the browser). Throwaway values for the simulation.
const canvaEnv = { CANVA_CLIENT_ID: "simulated-client", CANVA_CLIENT_SECRET: "simulated-secret", CANVA_TOKEN_KEY: randomBytes(32).toString("base64"), CANVA_API_BASE: fake.url };
Object.assign(process.env, canvaEnv);
await sb.from("canva_connections").delete().eq("id", "default");
await new SupabaseCanvaTokenStore(sb, canvaEnv.CANVA_TOKEN_KEY, undefined).save({ accessToken: "simulated", refreshToken: "simulated-refresh", expiresAt: Date.now() + 3600_000 });

const editor = await ensureEditor(sb);
const [defA, defB] = DEMO_ASSOCIATIONS as [(typeof DEMO_ASSOCIATIONS)[number], (typeof DEMO_ASSOCIATIONS)[number]];
const assoc = { A: await ensureAssociation(sb, defA, editor, FIX), B: await ensureAssociation(sb, defB, editor, FIX) };
const interview = await readFile(resolve(FIX, "interview-speech.mp4"));
const wide = await readFile(resolve(FIX, "broll-wide.mp4"));
const story: Record<"A" | "B", Awaited<ReturnType<typeof createDemoStory>>> = {} as never;
for (const k of ["A", "B"] as const) {
  story[k] = await createDemoStory(sb, assoc[k], editor, { knownFacts: "The company installed rooftop solar last year. The panels have been running for six months." }, 21, "Illustrative: solar keeps a food line running");
}
const req = (k: "A" | "B", type: string) => story[k].requirements.find((r) => r.shot_type === type)!;
const latest = async (k: "A" | "B") => (await sb.from("canva_outputs").select("*").eq("story_id", story[k].storyId).order("created_at", { ascending: false }).limit(1).single()).data!;
const autofills = () => fake.log.filter((l) => l.path === "/autofills" && l.method === "POST");

await check("same illustrative story delivered for both fictional associations; first cuts and Canva jobs run", async () => {
  for (const k of ["A", "B"] as const) {
    await deliver(story[k].token, "interview.mp4", interview, [req(k, "medium-interview").id]);
    await deliver(story[k].token, "wide.mp4", wide, [req(k, "wide-establishing").id]);
  }
  await worker();
  // The speaker agreed to be named (in the app an editor enters this on the review page).
  for (const k of ["A", "B"] as const) await sb.from("media").update({ speaker_name: "Placeholder Speaker", speaker_role: "Food processing business owner (fictional)" }).eq("story_id", story[k].storyId).eq("role", "interview");
  for (const k of ["A", "B"] as const) assert.equal((await api(story[k].token, "/submit", { body: { consent: true } })).body.started, true);
  await worker();
  const out: string[] = [];
  for (const k of ["A", "B"] as const) {
    const { data: st } = await sb.from("stories").select("status").eq("id", story[k].storyId).single();
    assert.equal(st?.status, "first-cut-ready");
    const o = await latest(k);
    assert.equal(o.status, "needs-visual-review", JSON.stringify(o.problems));
    out.push(`${k}: ${o.status}, pages ${o.pages.join(",")}`);
  }
  return out.join("; ");
});

await check("each association's own Canva variant is used, as a NEW design (create_from_design, never update_design)", async () => {
  const calls = autofills();
  assert.equal(calls.length, 2);
  const ids = calls.map((c) => (c.body as { design_id: string }).design_id).sort();
  assert.deepEqual(ids, ["DAHdr-atytE", "DAHdr5FgZrg"]);
  for (const c of calls) assert.equal((c.body as { type: string }).type, "create_from_design");
  assert.ok(!fake.log.some((l) => JSON.stringify(l.body ?? "").includes("update_design")));
  const a = await latest("A");
  const b = await latest("B");
  assert.notEqual(a.design_id, b.design_id);
  assert.equal(a.variant_design_id, "DAHdr5FgZrg");
  assert.equal(b.variant_design_id, "DAHdr-atytE");
  return `${a.design_id} from DAHdr5FgZrg, ${b.design_id} from DAHdr-atytE`;
});

await check("nothing invented: verbatim quote, named speaker, no impact figure, every text field sent", async () => {
  const data = (autofills()[0]!.body as { data: Record<string, { type: string; text?: string; asset_id?: string }> }).data;
  const { data: r } = await sb.from("renders").select("report").eq("story_id", story.A.storyId).single();
  const edl = JSON.parse((await stored(sb, (r!.report as { files: Record<string, string> }).files["edl.json"]!)).toString()) as { tracks: { dialogue: Array<{ transcript: string }> } };
  assert.ok(edl.tracks.dialogue.some((d) => d.transcript.trim() === data.quote_text!.text), `quote "${data.quote_text!.text}" is not a whole line of the cut`);
  assert.equal(data.speaker_name!.text, "Placeholder Speaker");
  for (const f of ["impact_heading", "impact_value", "impact_description", "impact_source_period"]) assert.equal(data[f]!.text, "", f);
  assert.equal(Object.values(data).filter((v) => v.type === "text").length, 12);
  assert.equal(data.association_website!.text, defA.website);
  assert.equal(data.story_photo!.type, "image");
  const o = await latest("A");
  assert.deepEqual(o.pages, [1, 2, 4]);
  assert.match(JSON.stringify(o.omitted), /No approved impact figure/);
  return `quote: "${data.quote_text!.text}"`;
});

await check("outputs are tied to the story and render, previews are private, the master stays untouched", async () => {
  for (const k of ["A", "B"] as const) {
    const o = await latest(k);
    const { data: r } = await sb.from("renders").select("id").eq("story_id", story[k].storyId).single();
    assert.equal(o.render_id, r!.id);
    assert.equal(o.registry_version, "2026-12-14.1");
    for (const [page, path] of Object.entries(o.previews as Record<string, string>)) {
      assert.ok(path.startsWith(`${assoc[k]}/${story[k].storyId}/canva/`), path);
      await writeFile(`${OUT}/${k}-card-${page}.png`, await stored(sb, path));
    }
  }
  const anon = await fetch(`http://127.0.0.1:54321/storage/v1/object/public/media/${Object.values((await latest("A")).previews as Record<string, string>)[0]}`);
  assert.notEqual(anon.status, 200);
});

await check("unchanged inputs are not regenerated (no new Canva design)", async () => {
  const before = autofills().length;
  const { data: r } = await sb.from("renders").select("id").eq("story_id", story.A.storyId).single();
  await sb.from("jobs").insert({ kind: "canva", story_id: story.A.storyId, dedupe_key: `canva:${r!.id}:again`, payload: { renderId: r!.id } });
  await worker();
  assert.equal(autofills().length, before);
  const o = await latest("A");
  assert.ok(o.reused_from, "expected a reused output");
  assert.equal(o.status, "needs-visual-review");
});

await check("layout check: a page Canva let overflow is caught and never marked ready", async () => {
  fake.overflow = true;
  const { data: r } = await sb.from("renders").select("id").eq("story_id", story.A.storyId).single();
  // A confirmed figure changes the inputs, so the cards are made again.
  await sb.from("stories").update({ confirmed_impact: { heading: "Verified outcome", value: "6", description: "months running", sourcePeriod: "Owner's records, illustrative", confirmedBy: DEMO_EDITOR.email } }).eq("id", story.A.storyId);
  await sb.from("jobs").insert({ kind: "canva", story_id: story.A.storyId, dedupe_key: `canva:${r!.id}:overflow`, payload: { renderId: r!.id } });
  await worker();
  fake.overflow = false;
  const o = await latest("A");
  assert.equal(o.status, "failed-validation");
  assert.match(JSON.stringify(o.problems), /quote ran into the speaker name/);
  assert.deepEqual(o.pages, [1, 2, 3, 4]);
  return (o.problems as string[]).join(" ");
});

const browser = await chromium.launch();
await check("editor sees the cards on the review page, cannot confirm a failed check, confirms after a clean remake", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${APP}/sign-in`);
  await page.fill('input[name="email"]', DEMO_EDITOR.email);
  await page.fill('input[name="password"]', DEMO_EDITOR.password);
  await Promise.all([page.waitForURL(`${APP}/`), page.click('button:has-text("Sign in")')]);
  const review = `${APP}/stories/${story.A.storyId}/review`;
  await page.goto(review);
  await page.click('[data-testid="more"] > summary'); // social cards sit under More
  assert.match((await page.textContent('[data-testid="canva-status"]')) ?? "", /layout check failed/);
  assert.equal(await page.locator('button:has-text("I have checked the cards")').count(), 0);
  await page.locator('[data-testid="canva-section"]').screenshot({ path: `${OUT}/review-canva-failed.png` });
  await Promise.all([page.waitForLoadState("networkidle"), page.click('button:has-text("Make the cards again")')]);
  await worker();
  await page.goto(review);
  await page.click('[data-testid="more"] > summary'); // social cards sit under More
  assert.match((await page.textContent('[data-testid="canva-status"]')) ?? "", /check them and confirm/);
  assert.equal(await page.locator('[data-testid="canva-section"] img').count(), 4);
  await page.locator('[data-testid="canva-section"]').screenshot({ path: `${OUT}/review-canva-ready-to-check.png` });
  await Promise.all([page.waitForLoadState("networkidle"), page.click('button:has-text("I have checked the cards")')]);
  await page.goto(review);
  await page.click('[data-testid="more"] > summary'); // social cards sit under More
  assert.match((await page.textContent('[data-testid="canva-status"]')) ?? "", /Checked and ready/);
  await page.goto(`${APP}/settings/canva`);
  const settings = (await page.textContent("main")) ?? "";
  assert.match(settings, /Component registry 2026-12-14\.1/);
  assert.doesNotMatch(settings, /simulated-secret/);
  await page.screenshot({ path: `${OUT}/settings-canva.png`, fullPage: true });
  await ctx.close();
});

await check("Canva unavailable: recorded with a plain reason, the FFmpeg films are untouched", async () => {
  const { data: r } = await sb.from("renders").select("id, report").eq("story_id", story.B.storyId).single();
  await sb.from("stories").update({ title: "Illustrative: solar keeps a food line going" }).eq("id", story.B.storyId);
  await sb.from("jobs").insert({ kind: "canva", story_id: story.B.storyId, dedupe_key: `canva:${r!.id}:off`, payload: { renderId: r!.id } });
  delete process.env.CANVA_CLIENT_ID;
  await worker();
  process.env.CANVA_CLIENT_ID = canvaEnv.CANVA_CLIENT_ID;
  const o = await latest("B");
  assert.equal(o.status, "unavailable");
  assert.match(JSON.stringify(o.problems), /not configured on the server/);
  const files = (r!.report as { files: Record<string, string> }).files;
  assert.ok((await stored(sb, files["landscape-16x9.mp4"]!)).length > 100_000);
  return (o.problems as string[])[0];
});

await check("publication package carries only the checked cards, with the editable design link", async () => {
  // Approvals are exercised in e2e-review; here the story is marked approved directly to build the package.
  const { data: r } = await sb.from("renders").select("id").eq("story_id", story.A.storyId).single();
  await sb.from("stories").update({ status: "approved" }).eq("id", story.A.storyId);
  await sb.from("jobs").insert({ kind: "package", story_id: story.A.storyId, dedupe_key: `package:${r!.id}`, payload: { renderId: r!.id } });
  await worker();
  const { data: pkg } = await sb.from("packages").select("storage_path").eq("story_id", story.A.storyId).single();
  const zip = `${OUT}/package-A.zip`;
  await writeFile(zip, await stored(sb, pkg!.storage_path));
  const list = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n");
  for (const n of [1, 2, 3, 4]) assert.ok(list.includes(`story-package/canva-social-cards/card-${n}.png`), list.join(","));
  execFileSync("unzip", ["-q", "-o", zip, "-d", `${OUT}/package-A`]);
  const md = await readFile(`${OUT}/package-A/story-package/story.md`, "utf8");
  assert.match(md, /Social cards generated in Canva/);
  assert.match(md, /canva\.com\/design\/DFAKE/);
  return list.filter((f) => f.includes("canva")).join(", ");
});

await browser.close();
await fake.close();
console.log(JSON.stringify({ storyA: story.A.storyId, storyB: story.B.storyId, results }, null, 2));
process.exit(results.every((r) => r.ok) ? 0 : 1);
