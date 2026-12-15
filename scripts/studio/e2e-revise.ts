/**
 * Focused revision end to end against the RUNNING local app: an editor corrects a misheard
 * caption word and the call to action on the review page; the worker makes version 2 from the
 * same footage and transcript (nothing re-uploaded or re-transcribed); approvals start again.
 *
 *   npx tsx scripts/studio/e2e-revise.ts
 */
import assert from "node:assert/strict";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { APP, api, deliver, stored, worker } from "./client.ts";
import { admin, createDemoStory, DEMO_ASSOCIATIONS, DEMO_EDITOR, ensureAssociation, ensureEditor } from "./seed.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");
const FIX = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
const OUT = "/tmp/e2e-revise";
await mkdir(OUT, { recursive: true });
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

const editor = await ensureEditor(sb);
const def = DEMO_ASSOCIATIONS[0]!;
const assoc = await ensureAssociation(sb, def, editor, FIX);
const s = await createDemoStory(sb, assoc, editor, { knownFacts: "The panels have been running for six months." }, 21, "Illustrative: what did the bank ask for?");
const req = (t: string) => s.requirements.find((r) => r.shot_type === t)!;
const transcriptCache = resolve(".worker-e2e/.cache/transcripts");
const countCache = async () => (await readdir(transcriptCache).catch(() => [])).length;

let v1: { id: string; files: Record<string, string> };
await check("first cut made (version 1)", async () => {
  await deliver(s.token, "interview.mp4", await readFile(resolve(FIX, "interview-speech.mp4")), [req("medium-interview").id]);
  await deliver(s.token, "wide.mp4", await readFile(resolve(FIX, "broll-wide.mp4")), [req("wide-establishing").id]);
  await worker();
  assert.equal((await api(s.token, "/submit", { body: { consent: true } })).body.started, true);
  await worker();
  const { data } = await sb.from("renders").select("id, version, report").eq("story_id", s.storyId).single();
  v1 = { id: data!.id, files: (data!.report as { files: Record<string, string> }).files };
  assert.ok(v1.files["editorial-plan.json"], "editorial plan stored");
  return `files: ${Object.keys(v1.files).join(", ")}`;
});

const mediaBefore = (await sb.from("media").select("id", { count: "exact", head: true }).eq("story_id", s.storyId)).count;
const cacheBefore = await countCache();
const browser = await chromium.launch();
let srt1 = "";
await check("editor corrects a caption and the call to action on the review page", async () => {
  srt1 = (await stored(sb, v1.files["landscape-16x9.srt"]!)).toString();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${APP}/sign-in`);
  await page.fill('input[name="email"]', DEMO_EDITOR.email);
  await page.fill('input[name="password"]', DEMO_EDITOR.password);
  await Promise.all([page.waitForURL(`${APP}/`), page.click('button:has-text("Sign in")')]);
  await page.goto(`${APP}/stories/${s.storyId}/review`);
  const areas = page.locator('[data-testid="revise-section"] textarea');
  const n = await areas.count();
  assert.ok(n >= 1);
  // Correct one word in the first caption (stand-in for a mishearing), whatever the transcriber heard.
  const first = (await areas.nth(0).inputValue()).trim();
  const fixed = first.replace(/\b(\w+)([.!?]?)$/, "corrected$2");
  await areas.nth(0).fill(fixed);
  await page.click('[data-testid="revise-section"] details > summary');
  await page.fill('input[name="ctaTitle"]', "Share your finance questions");
  await page.locator('[data-testid="revise-section"]').screenshot({ path: `${OUT}/revise-form.png` });
  await Promise.all([page.waitForURL(/revising=1/), page.click('button:has-text("Make the next version")')]);
  await ctx.close();
  return `“${first}” → “${fixed}”`;
});

await check("version 2 made from the same footage and transcript; approvals start again", async () => {
  const log = await worker();
  const { data: rs } = await sb.from("renders").select("id, version, report").eq("story_id", s.storyId).order("version");
  assert.equal(rs!.length, 2, JSON.stringify(log));
  const v2 = rs![1]!;
  const rep = v2.report as { files: Record<string, string>; revision: { changes: string[]; fromVersion: number } };
  assert.equal(rep.revision.fromVersion, 1);
  assert.ok(rep.revision.changes.some((c) => c.startsWith("Caption corrected")), rep.revision.changes.join(" | "));
  assert.ok(rep.revision.changes.some((c) => c.startsWith("Call to action")));
  const srt2 = (await stored(sb, rep.files["landscape-16x9.srt"]!)).toString();
  assert.match(srt2, /corrected/);
  assert.notEqual(srt1, srt2);
  const film = `${OUT}/v2.mp4`;
  await writeFile(film, await stored(sb, rep.files["landscape-16x9.mp4"]!));
  assert.equal((await sb.from("media").select("id", { count: "exact", head: true }).eq("story_id", s.storyId)).count, mediaBefore, "no new uploads");
  assert.equal(await countCache(), cacheBefore, "no new transcription");
  assert.ok(!log.some((l) => /first-cut/.test(l)), "no new first-cut job");
  const { data: ap } = await sb.from("approvals").select("id").eq("render_id", v2.id);
  assert.equal(ap!.length, 0);
  const { data: vi1 } = await sb.from("verification_items").select("id").eq("render_id", v1.id);
  const { data: vi2 } = await sb.from("verification_items").select("id").eq("render_id", v2.id);
  assert.equal(vi2!.length, vi1!.length);
  return rep.revision.changes.join(" | ");
});

await check("the review page shows version 2 and the version history", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${APP}/sign-in`);
  await page.fill('input[name="email"]', DEMO_EDITOR.email);
  await page.fill('input[name="password"]', DEMO_EDITOR.password);
  await Promise.all([page.waitForURL(`${APP}/`), page.click('button:has-text("Sign in")')]);
  await page.goto(`${APP}/stories/${s.storyId}/review`);
  assert.match((await page.textContent('[data-testid="kicker"]')) ?? "", /Version 2/);
  await page.click('[data-testid="more"] > summary');
  const aside = (await page.textContent('[data-testid="more"]')) ?? "";
  assert.match(aside, /Version 1/);
  assert.match(aside, /Caption corrected/);
  await page.screenshot({ path: `${OUT}/review-v2.png`, fullPage: true });
  await ctx.close();
});

await browser.close();
console.log(JSON.stringify({ story: s.storyId, results }, null, 2));
process.exit(results.every((r) => r.ok) ? 0 : 1);
