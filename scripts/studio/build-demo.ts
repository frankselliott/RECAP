/**
 * Builds the leadership demo's completed story by running the REAL pipeline end to end on the
 * illustrative fixtures, then exports a static, public copy for /demo (no account, no live
 * processing, nothing read from private storage at view time).
 *
 *   contributor link → uploads → automatic checks → first cut (v1) → fact check confirmed
 *   → focused revision (v2: misheard word corrected, speaker named, weak opening removed)
 *   → RECAP editorial, association and featured-organisation approvals (same rules engine
 *     as the web app) → publication package → apps/web/public/demo/<slug>/
 *
 * Every word, film and file in the export comes from that run. The footage is a computer voice
 * over a test pattern, so the export is labelled illustrative throughout. Swap in a real,
 * consented story by running this against it (see docs/DEMO.md).
 *
 * Needs the local stack (Supabase, `next start`) like the other e2e scripts:
 *   npx tsx scripts/studio/build-demo.ts
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { promisify } from "node:util";
import { recordDecision, resolveVerification, type Actor } from "@studio/core";
import { createRequire } from "node:module";
import { APP, api, deliver, stored, worker } from "./client.ts";
import { admin, createDemoStory, DEMO_ASSOCIATIONS, DEMO_EDITOR, ensureAssociation, ensureEditor, ensureReviewer, reviewerEmail } from "./seed.ts";

const run = promisify(execFile);
const FIX = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
const SLUG = "solar-food-line";
const OUT = resolve("apps/web/public/demo", SLUG);
const TMP = "/tmp/build-demo";
const sb = admin();
const step = (s: string) => console.log("•", s);

await rm(TMP, { recursive: true, force: true });
await mkdir(TMP, { recursive: true });
const editor = await ensureEditor(sb);
const def = DEMO_ASSOCIATIONS[0]!;
const assoc = await ensureAssociation(sb, def, editor, FIX);
const reviewer = await ensureReviewer(sb, def.slug, assoc);

// 1. Story and brief. The known fact deliberately disagrees with the interview, so the fact check has work to do.
const S = await createDemoStory(sb, assoc, editor, {
  whatIsHappening: "Illustrative: a member food processor installed rooftop solar after power cuts kept stopping its production lines.",
  audience: "Other association members considering rooftop solar",
  desiredOutcome: "Members see a practical example and ask the association for help with finance",
  knownFacts: "The company installed rooftop solar last year. The panels have been running for 9 months.",
}, 21, "Illustrative: solar keeps a food line running");
const req = (type: string) => S.requirements.find((r) => r.shot_type === type)!;
step(`story ${S.storyId}`);

// 2. Contributor uploads through the public contributor API (same path a phone uses).
await deliver(S.token, "interview.mp4", await readFile(resolve(FIX, "interview-speech.mp4")), [req("medium-interview").id]);
await deliver(S.token, "factory-wide.mp4", await readFile(resolve(FIX, "broll-wide.mp4")), [req("wide-establishing").id]);
const detail = (S.requirements.find((r) => r.shot_type === "infrastructure") ?? S.requirements.find((r) => r.shot_type === "detail"));
await deliver(S.token, "panel-detail.mp4", await readFile(resolve(FIX, "broll-detail.mp4")), detail ? [detail.id] : []);
await worker();
const sub = await api(S.token, "/submit", { body: { consent: true } });
assert.equal(sub.body.started, true, JSON.stringify(sub.body));
await worker();
const v1 = await latestRender();
assert.equal(v1.version, 1);
step("first cut v1 made");

// 3. Fact check: a person confirms which figure is right; the record keeps how it was checked.
const { data: facts } = await sb.from("verification_items").select("id, kind, message").eq("render_id", v1.id).is("resolved_at", null);
for (const f of facts ?? []) {
  const resolution = f.kind === "contradiction"
    ? "Illustrative: the member confirmed six months; the brief's nine months was a typo. The speaker's words stay as said."
    : "Illustrative: the member confirmed the bank's request by email (fictional). The figure stays as said.";
  const r = await resolveVerification(sb, { itemId: f.id, storyId: S.storyId, userId: editor, resolution });
  assert.ok(r.ok, JSON.stringify(r));
}
step(`${facts?.length ?? 0} fact check(s) confirmed`);

// 4. Focused revision through the worker, using the script the computer voice actually read as ground truth.
const plan = JSON.parse((await stored(sb, v1.report.files["editorial-plan.json"]!)).toString("utf8")) as {
  excerpts: { id: string; transcript: string }[];
  speakers: { assetId: string; name: string }[];
};
const ops: Record<string, unknown>[] = [];
for (const ex of plan.excerpts) {
  if (/my name is/i.test(ex.transcript) && plan.excerpts.length > 2) ops.push({ op: "remove-excerpt", excerptId: ex.id });
  else if (/\bcorrect your bills\b/i.test(ex.transcript)) ops.push({ op: "correct-caption", excerptId: ex.id, text: ex.transcript.replace(/\bcorrect your bills\b/i, "collect your bills") });
}
for (const sp of plan.speakers) ops.push({ op: "rename-speaker", assetId: sp.assetId, name: "Placeholder Speaker", role: "Computer voice (fictional)" });
await sb.from("jobs").insert({ kind: "revise", story_id: S.storyId, dedupe_key: `revise:${v1.id}:demo`, payload: { renderId: v1.id, ops, requestedBy: DEMO_EDITOR.email } });
await worker();
const v2 = await latestRender();
assert.equal(v2.version, 2, "revised version not made");
step(`revised v2: ${(v2.report.revision?.changes ?? []).join(" | ")}`);

// 5. Three approvals on v2, through the same rules the web pages use.
const asEditor: Actor = { userId: editor, label: DEMO_EDITOR.email, recapEditor: true, reviewerFor: [] };
const asReviewer: Actor = { userId: reviewer, label: reviewerEmail(def.slug), recapEditor: false, reviewerFor: [assoc] };
const asOrg: Actor = { label: "Illustrative Food Processing Co. (review link)", recapEditor: false, reviewerFor: [], featuredOrgLinkFor: v2.id };
for (const [stage, actor] of [["editorial", asEditor], ["association", asReviewer], ["featured-org", asOrg]] as const) {
  const r = await recordDecision(sb, { storyId: S.storyId, renderId: v2.id, stage, decision: "approved", actor });
  assert.ok(r.ok, `${stage}: ${JSON.stringify(r)}`);
}
await worker();
const { data: pkg } = await sb.from("packages").select("storage_path, manifest").eq("render_id", v2.id).single();
assert.ok(pkg, "package not built");
step("approved and packaged");

// 6. Static export for /demo.
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await writeFile(join(TMP, "pkg.zip"), await stored(sb, pkg.storage_path));
await run("unzip", ["-q", "-o", "pkg.zip"], { cwd: TMP });
const P = join(TMP, "story-package");
const ff = (args: string[]) => run("ffmpeg", ["-v", "error", "-y", ...args], { maxBuffer: 1 << 24 });
// Web copies: smaller than the package masters, same edit. Captions are burned in, as in the package.
await ff(["-i", join(P, "landscape-16x9.mp4"), "-vf", "scale=1280:-2", "-c:v", "libx264", "-preset", "slow", "-crf", "30", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", join(OUT, "film-16x9.mp4")]);
await ff(["-i", join(P, "vertical-9x16.mp4"), "-vf", "scale=540:-2", "-c:v", "libx264", "-preset", "slow", "-crf", "30", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", join(OUT, "film-9x16.mp4")]);
await ff(["-i", join(P, "thumbnail.png"), "-vf", "scale=1280:-2", "-q:v", "4", join(OUT, "poster.jpg")]);
// WebVTT copy of the subtitles for the web player (captions are also burned into the film).
await writeFile(join(OUT, "landscape-16x9.vtt"), "WEBVTT\n\n" + (await readFile(join(P, "landscape-16x9.srt"), "utf8")).replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, "$1.$2"));
for (const f of ["landscape-16x9.srt", "story.md", "written-story.md", "social-copy.md", "approval-record.json"]) await writeFile(join(OUT, f), await readFile(join(P, f)));

const { data: story } = await sb.from("stories").select("title, format, capture_method, status, illustrative, created_at, associations(name, website, cta_headline, cta_action)").eq("id", S.storyId).single();
const { data: brief } = await sb.from("briefs").select("content, generator, version").eq("story_id", S.storyId).order("version", { ascending: false }).limit(1).single();
const { data: media } = await sb.from("media").select("id, original_name, role, speaker_name, speaker_role, size_bytes, status, check_report, storage_path, media_requirements(shot_requirements(key, shot_type, what_to_film, status))").eq("story_id", S.storyId).order("created_at");
const { data: shots } = await sb.from("shot_requirements").select("id, key, shot_type, status, what_to_film").eq("story_id", S.storyId).order("position");
const { data: renders } = await sb.from("renders").select("version, method, created_at, report").eq("story_id", S.storyId).order("version");
const { data: verification } = await sb.from("verification_items").select("kind, message, quote, at_sec, brief_statement, resolution").eq("render_id", v2.id);
const { data: approvals } = await sb.from("approvals").select("stage, decision, decided_by_label, created_at").eq("render_id", v2.id).order("created_at");

const footage = [];
for (const [i, m] of (media ?? []).entries()) {
  const local = join(TMP, `src-${i}.mp4`);
  await writeFile(local, await stored(sb, m.storage_path));
  const still = `footage-${i + 1}.jpg`;
  await ff(["-ss", "2", "-i", local, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "5", join(OUT, still)]);
  const rep = m.check_report as { durationSec?: number; width?: number; height?: number; findings?: string[] } | null;
  footage.push({
    name: m.original_name,
    role: m.role,
    still,
    durationSec: rep?.durationSec ?? null,
    resolution: rep?.width ? `${rep.width}×${rep.height}` : null,
    sizeBytes: m.size_bytes,
    checks: m.status === "checked" ? "Passed automatic checks" : m.status,
    findings: rep?.findings ?? [],
    speaker: m.speaker_name ? [m.speaker_name, m.speaker_role].filter(Boolean).join(", ") : null,
    fulfils: ((m.media_requirements ?? []) as unknown as { shot_requirements: { key: string; what_to_film: string } | null }[]).map((x) => x.shot_requirements?.what_to_film).filter(Boolean),
  });
}
const fulfilled = new Set(footage.flatMap((f) => f.fulfils));
const assocRow = story!.associations as unknown as { name: string; website: string | null; cta_headline: string | null; cta_action: string | null };
const demo = {
  kind: "completed-example",
  label: "Illustrative demonstration. Fictional association, computer voice over a test pattern. Not a real story.",
  builtAt: new Date().toISOString(),
  builtWith: "scripts/studio/build-demo.ts (the real Story Studio pipeline, run locally on illustrative fixtures)",
  title: story!.title,
  association: { name: assocRow.name, website: assocRow.website },
  format: story!.format,
  captureMethod: story!.capture_method,
  brief: { ...brief!.content, generator: brief!.generator },
  shots: (shots ?? []).map((s) => ({ key: s.key, shotType: s.shot_type, status: s.status, whatToFilm: s.what_to_film, supplied: fulfilled.has(s.what_to_film) })),
  footage,
  versions: (renders ?? []).map((r) => {
    const rep = r.report as { renders?: { name: string; durationSec: number }[]; revision?: { changes: string[] }; planner?: { planner: string; model?: string } };
    return { version: r.version, method: r.method, durationSec: rep.renders?.find((x) => x.name === "landscape-16x9")?.durationSec ?? null, planner: rep.planner?.planner ?? null, changes: rep.revision?.changes ?? [] };
  }),
  verification: verification ?? [],
  approvals: (approvals ?? []).map((a) => ({ stage: a.stage, decision: a.decision, by: a.decided_by_label, at: a.created_at })),
  files: {
    film16x9: "film-16x9.mp4",
    film9x16: "film-9x16.mp4",
    poster: "poster.jpg",
    subtitles: "landscape-16x9.srt",
    storySheet: "story.md",
    writtenStory: "written-story.md",
    socialCopy: "social-copy.md",
    approvalRecord: "approval-record.json",
  },
  packageContents: (pkg.manifest as { files?: string[] }).files ?? [],
};
await writeFile(join(OUT, "demo.json"), JSON.stringify(demo, null, 2) + "\n");
// Screens for "Experience the workflow": the editor app (signed in) and the simulated phone assignment.
const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");
const browser = await chromium.launch();
await mkdir(join(OUT, "screens"), { recursive: true });
const ed = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const pg = await ed.newPage();
await pg.goto(`${APP}/sign-in`);
await pg.fill('input[name="email"]', DEMO_EDITOR.email);
await pg.fill('input[name="password"]', DEMO_EDITOR.password);
await Promise.all([pg.waitForURL(`${APP}/`), pg.click('button:has-text("Sign in")')]);
await pg.screenshot({ path: join(OUT, "screens", "stories.jpg"), type: "jpeg", quality: 70 });
await pg.goto(`${APP}/stories/${S.storyId}/review`);
await pg.screenshot({ path: join(OUT, "screens", "review.jpg"), type: "jpeg", quality: 70, fullPage: true });
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const ph = await phone.newPage();
const resp = await ph.goto(`${APP}/demo/workflow/contributor`);
assert.equal(resp?.status(), 200, "rebuild the web app so it includes /demo before running this script");
await ph.screenshot({ path: join(OUT, "screens", "contributor-phone.jpg"), type: "jpeg", quality: 70 });
await browser.close();

const { stdout } = await run("du", ["-sh", OUT]);
step(`exported ${OUT} (${stdout.trim().split("\t")[0]})`);

async function latestRender() {
  const { data } = await sb.from("renders").select("id, version, report").eq("story_id", S.storyId).order("version", { ascending: false }).limit(1).single();
  assert.ok(data, "no render");
  return data as { id: string; version: number; report: { files: Record<string, string>; revision?: { changes: string[] } } };
}
