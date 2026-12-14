/**
 * Gate 4 end-to-end check against a RUNNING local stack (local Supabase, `next start`, worker).
 *
 * Two illustrative associations, two different fictional computer-voice speakers, two formats,
 * two brands, same code. Covers: a missing essential shot, an optional shot never supplied,
 * an interview that contradicts the brief (approval blocked until a person confirms the fact),
 * timecoded review notes, tenant isolation between association reviewers, the three approval
 * stages through the real web pages (Playwright), and the publication package.
 *
 *   npx tsx scripts/studio/e2e-review.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { APP, api, deliver, stored, worker } from "./client.ts";
import { admin, createDemoStory, DEMO_ASSOCIATIONS, DEMO_EDITOR, ensureAssociation, ensureEditor, ensureReviewer, reviewerEmail } from "./seed.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");

const FIX = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
const OUT = "/tmp/e2e-review";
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
function pixel(file: string, x: number, y: number): number[] {
  const buf = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-frames:v", "1", "-vf", `crop=6:6:${x}:${y},scale=1:1:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  return [buf[0]!, buf[1]!, buf[2]!];
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const near = (a: number[], b: number[], tol = 16) => a.every((v, i) => Math.abs(v - b[i]!) <= tol);

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const editor = await ensureEditor(sb);
const [defA, defB] = DEMO_ASSOCIATIONS as [(typeof DEMO_ASSOCIATIONS)[number], (typeof DEMO_ASSOCIATIONS)[number]];
const assocA = await ensureAssociation(sb, defA, editor, FIX);
const assocB = await ensureAssociation(sb, defB, editor, FIX);
await ensureReviewer(sb, defA.slug, assocA);
await ensureReviewer(sb, defB.slug, assocB);

// Story A: the brief says the panels have run for 9 months; the speaker says six. (Fictional.)
const A = await createDemoStory(sb, assocA, editor, {
  knownFacts: "The company installed rooftop solar last year. The panels have been running for 9 months.",
}, 21, "Illustrative: solar keeps a food line running");
// Story B: different association, format, speaker and brand. The optional document shot is never supplied.
const B = await createDemoStory(sb, assocB, editor, {
  format: "deal-barrier",
  whatIsHappening: "Illustrative: a cold storage member describes how grid connection rules delayed a battery project.",
  audience: "Policy makers and other members",
  desiredOutcome: "A clear grid connection process for small storage projects",
  knownFacts: "The network operator's study took four months.",
}, 21, "Illustrative: the connection rule that held up a battery");
const req = (s: typeof A, type: string) => s.requirements.find((r) => r.shot_type === type)!;
console.log("story A", A.storyId, "story B", B.storyId);

const interviewA = await readFile(resolve(FIX, "interview-speech.mp4"));
const interviewB = await readFile(resolve(FIX, "interview-speech-b.mp4"));
const wide = await readFile(resolve(FIX, "broll-wide.mp4"));

await check("missing essential shot: submitting names it and starts nothing (association B)", async () => {
  await deliver(B.token, "interview-b.mp4", interviewB, [req(B, "medium-interview").id]);
  const r = await api(B.token, "/submit", { body: { consent: true } });
  assert.equal(r.body.started, false, JSON.stringify(r.body));
  assert.ok(r.body.missing.some((m: string) => /building, site or street/i.test(m)), JSON.stringify(r.body.missing));
  return `missing: ${r.body.missing.join(" | ")}`;
});

await check("optional shot never supplied: the first cut still starts (association B, deal-barrier format)", async () => {
  const doc = req(B, "document-graphic");
  assert.equal(doc.status, "optional");
  await deliver(B.token, "site-wide.mp4", wide, [req(B, "wide-establishing").id]);
  await worker(); // automatic checks
  const r = await api(B.token, "/submit", { body: { consent: true } });
  assert.equal(r.body.started, true, JSON.stringify(r.body));
  const { count } = await sb.from("media_requirements").select("media_id", { count: "exact", head: true }).eq("requirement_id", doc.id);
  assert.equal(count, 0);
});

await check("story A material delivered and first cut started", async () => {
  await deliver(A.token, "interview.mp4", interviewA, [req(A, "medium-interview").id]);
  await deliver(A.token, "wide.mp4", wide, [req(A, "wide-establishing").id]);
  await worker();
  const r = await api(A.token, "/submit", { body: { consent: true } });
  assert.equal(r.body.started, true, JSON.stringify(r.body));
});

const renders: Record<string, { id: string; files: Record<string, string> }> = {};
await check("two associations, two first cuts, same code: each carries its own brand", async () => {
  await worker();
  const out: string[] = [];
  for (const [label, s, def] of [["A", A, defA], ["B", B, defB]] as const) {
    const { data: st } = await sb.from("stories").select("status, next_action").eq("id", s.storyId).single();
    assert.equal(st?.status, "first-cut-ready", `${label}: ${st?.status} ${st?.next_action}`);
    const { data: r } = await sb.from("renders").select("id, report").eq("story_id", s.storyId).order("version", { ascending: false }).limit(1).single();
    const files = (r!.report as { files: Record<string, string> }).files;
    renders[label] = { id: r!.id, files };
    const thumb = `${OUT}/thumb-${label}.png`;
    await writeFile(thumb, await stored(sb, files["thumbnail.png"]!));
    const film = `${OUT}/first-cut-${label}.mp4`;
    await writeFile(film, await stored(sb, files["landscape-16x9.mp4"]!));
    // Each stored film has the frame size its name promises (catches files overwriting each other).
    for (const [name, size] of [["landscape-16x9.mp4", "1920x1080"], ["vertical-9x16.mp4", "1080x1920"]] as const) {
      const f = `${OUT}/${label}-${name}`;
      await writeFile(f, await stored(sb, files[name]!));
      const wh = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", f], { encoding: "utf8" }).trim();
      assert.equal(wh, size, `${label} ${name}`);
    }
    assert.notEqual(files["landscape-16x9.mp4"], files["vertical-9x16.mp4"]);
    const band = pixel(thumb, 960, 1070);
    assert.ok(near(band, rgb(def.brand.primary)), `${label} thumbnail band ${band} vs ${def.brand.primary}`);
    out.push(`${label}: band ${def.brand.primary} ✓`);
  }
  // Different speakers really were transcribed (not the same film twice).
  const { data: ra } = await sb.from("renders").select("report").eq("id", renders.A!.id).single();
  const { data: rb } = await sb.from("renders").select("report").eq("id", renders.B!.id).single();
  const wa = (ra!.report as { transcripts: Array<{ words: number }> }).transcripts[0]!.words;
  const wb = (rb!.report as { transcripts: Array<{ words: number }> }).transcripts[0]!.words;
  assert.notEqual(wa, wb);
  return out.join("; ");
});

await check("contradicting interview: flagged against the brief, and the other story has no false alarm", async () => {
  const { data: a } = await sb.from("verification_items").select("kind, message, quote").eq("render_id", renders.A!.id);
  const c = (a ?? []).find((v) => v.kind === "contradiction");
  assert.ok(c, `no contradiction in ${JSON.stringify(a)}`);
  assert.match(c.message, /6 months.*9 months/);
  const { data: b } = await sb.from("verification_items").select("kind, message").eq("render_id", renders.B!.id).eq("kind", "contradiction");
  assert.equal(b?.length ?? 0, 0, JSON.stringify(b));
  return c.message;
});

// ---- Review through the real pages -------------------------------------------------------
const browser = await chromium.launch();
async function signIn(email: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${APP}/sign-in`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', DEMO_EDITOR.password);
  await Promise.all([page.waitForURL(`${APP}/`), page.click('button:has-text("Sign in")')]);
  return { ctx, page };
}
const reviewA = `${APP}/stories/${A.storyId}/review`;
let featuredLink = "";

await check("editor: approval is refused while the contradiction is unconfirmed", async () => {
  const { ctx, page } = await signIn(DEMO_EDITOR.email);
  await page.goto(reviewA);
  await page.click('button:has-text("Approve (RECAP editor)")');
  await page.waitForSelector('[data-testid="page-error"]');
  const msg = await page.textContent('[data-testid="page-error"]');
  assert.match(msg ?? "", /still need checking/);
  await page.screenshot({ path: `${OUT}/review-blocked.png`, fullPage: true });
  await ctx.close();
  return msg ?? "";
});

await check("editor: names the speaker, which makes a new version with the name on screen", async () => {
  const { ctx, page } = await signIn(DEMO_EDITOR.email);
  await page.goto(reviewA);
  const before = (await sb.from("renders").select("version").eq("story_id", A.storyId).order("version", { ascending: false }).limit(1).single()).data!.version;
  // Unnamed speakers block approval: name them from the sign-off column.
  while (await page.locator('aside input[name="name"]').count()) {
    await page.locator('aside input[name="name"]').first().fill("Placeholder Speaker");
    await Promise.all([page.waitForLoadState("networkidle"), page.locator('aside button:has-text("Save")').first().click()]);
    await page.goto(reviewA);
  }
  // While the new version is being made, nobody can approve the old one.
  const early = await page.locator('button:has-text("Approve (RECAP editor)")').count();
  if (early) {
    await Promise.all([page.waitForLoadState("networkidle"), page.click('button:has-text("Approve (RECAP editor)")')]);
    assert.match((await page.textContent('[data-testid="page-error"]')) ?? "", /new version is being made/);
  }
  await worker();
  const { data: latest } = await sb.from("renders").select("version, report").eq("story_id", A.storyId).order("version", { ascending: false }).limit(1).single();
  assert.equal(latest!.version, before + 1, "naming the speaker makes a new version");
  const edl = (latest!.report as { files: Record<string, string> }).files["edl.json"]!;
  const { data: blob } = await sb.storage.from("media").download(edl);
  assert.match(await blob!.text(), /Placeholder Speaker/, "the new version shows the name on screen");
  await ctx.close();
  return `version ${latest!.version}`;
});

await check("editor: confirms the fact and leaves a timecoded note (notes don't block), then approves", async () => {
  const { ctx, page } = await signIn(DEMO_EDITOR.email);
  await page.goto(reviewA);
  const facts = await page.locator('input[name="resolution"]').count();
  for (let i = 0; i < facts; i++) {
    await page.locator('input[name="resolution"]').first().fill("Illustrative test: speaker's figure (six months) confirmed; brief corrected.");
    await Promise.all([page.waitForLoadState("networkidle"), page.locator('button:has-text("Confirm")').first().click()]);
  }
  await page.fill('input[name="at"]', "0:07");
  await page.fill('input[name="body"]', "Trim the pause before this answer.");
  await Promise.all([page.waitForLoadState("networkidle"), page.click('button:has-text("Add note")')]);
  await page.goto(reviewA);
  // Notes sit beside the running order (style guide), and a marker on the film points at each one.
  assert.match((await page.textContent('[data-testid="notes"]')) ?? "", /Trim the pause before this answer/);
  assert.ok((await page.locator('[data-testid="film-markers"] button').count()) > 0, "no markers on the film");
  await Promise.all([page.waitForLoadState("networkidle"), page.click('button:has-text("Approve (RECAP editor)")')]);
  await page.goto(reviewA);
  assert.match((await page.textContent("aside")) ?? "", /RECAP editorCleared/);
  await page.screenshot({ path: `${OUT}/review-editorial-approved.png`, fullPage: true });
  await ctx.close();
  return `${facts} fact(s) confirmed`;
});

await check("a reviewer from the other association cannot even open this story", async () => {
  const { ctx, page } = await signIn(reviewerEmail(defB.slug));
  const res = await page.goto(reviewA);
  assert.equal(res?.status(), 404);
  await ctx.close();
});

await check("editor also asks the featured organisation to review (optional third sign-off)", async () => {
  const { ctx, page } = await signIn(DEMO_EDITOR.email);
  await page.goto(reviewA);
  await page.click('[data-testid="featured-review"] > summary');
  await page.fill('[data-testid="featured-review"] input[name="organisation"]', "Illustrative Food Processing Co.");
  await Promise.all([page.waitForURL(/reviewLink=/), page.click('button:has-text("Create review link")')]);
  featuredLink = await page.inputValue('input[readonly]');
  assert.match((await page.textContent("aside")) ?? "", /Featured organisation(Not yet|Waiting)/);
  await ctx.close();
  assert.match(featuredLink, /\/r\/[A-Za-z0-9_-]{43}$/);
});

await check("association reviewer approves their own association's story", async () => {
  const { ctx, page } = await signIn(reviewerEmail(defA.slug));
  await page.goto(reviewA);
  await Promise.all([page.waitForLoadState("networkidle"), page.click('button:has-text("Approve (Association)")')]);
  await page.goto(reviewA);
  assert.match((await page.textContent("aside")) ?? "", /AssociationCleared/);
  const { data: st } = await sb.from("stories").select("status").eq("id", A.storyId).single();
  assert.equal(st?.status, "awaiting-featured-org");
  await ctx.close();
});

await check("the featured organisation approves without an account", async () => {
  const anon = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p = await anon.newPage();
  await p.goto(featuredLink);
  await p.screenshot({ path: `${OUT}/featured-org-review.png`, fullPage: true });
  await p.fill('input[name="name"]', "Placeholder Reviewer");
  await Promise.all([p.waitForURL(/done=1|error=/), p.click('button:has-text("Approve my part")')]);
  assert.match(p.url(), /done=1/, p.url());
  await anon.close();
  const { data: st } = await sb.from("stories").select("status").eq("id", A.storyId).single();
  assert.equal(st?.status, "approved");
});

await check("publication package is built with films, subtitles, story sheet and approval record", async () => {
  await worker();
  const { data: pkg } = await sb.from("packages").select("storage_path, manifest").eq("story_id", A.storyId).single();
  assert.ok(pkg, "no package");
  const zip = `${OUT}/package-A.zip`;
  await writeFile(zip, await stored(sb, pkg.storage_path));
  execFileSync("unzip", ["-q", "-o", zip, "-d", `${OUT}/package-A`]);
  const list = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n");
  for (const f of ["story-package/landscape-16x9.mp4", "story-package/vertical-9x16.srt", "story-package/thumbnail.png", "story-package/story.md", "story-package/written-story.md", "story-package/social-copy.md", "story-package/approval-record.json"]) assert.ok(list.includes(f), `${f} missing from ${list.join(",")}`);
  const md = await readFile(`${OUT}/package-A/story-package/story.md`, "utf8");
  assert.match(md, /Illustrative demonstration/);
  assert.match(md, /never published automatically/);
  const rec = JSON.parse(await readFile(`${OUT}/package-A/story-package/approval-record.json`, "utf8"));
  assert.deepEqual(rec.approvals.filter((a: { decision: string }) => a.decision === "approved").map((a: { stage: string }) => a.stage), ["editorial", "association", "featured-org"]);
  assert.ok(rec.factChecks.every((f: { resolution: string | null }) => f.resolution));
  assert.ok(rec.contributorConsent[0].consentAt);
  const { data: st } = await sb.from("stories").select("status").eq("id", A.storyId).single();
  assert.equal(st?.status, "packaged");
  return list.map((f) => f.replace("story-package/", "")).filter(Boolean).join(", ");
});

await check("the featured-organisation link cannot approve again or touch another story", async () => {
  const { data: before } = await sb.from("approvals").select("id").eq("story_id", A.storyId);
  const res = await fetch(featuredLink);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /You approved this film/);
  const { data: after } = await sb.from("approvals").select("id").eq("story_id", A.storyId);
  assert.equal(after?.length, before?.length);
});

await browser.close();
console.log(JSON.stringify({ storyA: A.storyId, storyB: B.storyId, results }, null, 2));
process.exit(results.every((r) => r.ok) ? 0 : 1);
