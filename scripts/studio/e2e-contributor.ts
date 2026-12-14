/**
 * Gate 3 end-to-end check against a RUNNING local stack:
 *   local Supabase + `next start` (apps/web) + the worker run in --once mode.
 *
 * Uses only SYNTHETIC fixtures (computer voice, test patterns). Exercises the real
 * HTTP routes a contributor's phone uses, real resumable TUS uploads into private
 * storage, an interrupted upload resumed from its server offset, bulk upload with
 * automatic classification, idempotent submission, a missing-essential-shot
 * submission, cross-story and revoked/expired link refusals, and the automatic
 * first cut through to stored renders.
 *
 *   npx tsx scripts/studio/e2e-contributor.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import * as tus from "tus-js-client";
import { admin, createDemoStory, DEMO_ASSOCIATIONS, ensureAssociation, ensureEditor } from "./seed.ts";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const FIX = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
const sb = admin();
const log = (...a: unknown[]) => console.log("•", ...a);
const results: { check: string; ok: boolean; detail?: string }[] = [];
async function check(name: string, fn: () => Promise<string | void>) {
  try {
    const d = await fn();
    results.push({ check: name, ok: true, detail: d || undefined });
    log("PASS", name, d ?? "");
  } catch (e) {
    results.push({ check: name, ok: false, detail: String(e instanceof Error ? e.message : e) });
    log("FAIL", name, e);
  }
}

async function api(token: string, path: string, init?: { method?: string; body?: unknown }) {
  const r = await fetch(`${APP}/api/contributor/${token}${path}`, { method: init?.method ?? (init?.body ? "POST" : "GET"), headers: { "content-type": "application/json" }, body: init?.body ? JSON.stringify(init.body) : undefined });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, any> };
}

type Target = { mediaId: string; upload: { endpoint: string; signature: string; bucket: string; objectName: string; anonKey: string } };
function tusOpts(t: Target, mime: string, extra: Partial<tus.UploadOptions> = {}): tus.UploadOptions {
  return {
    endpoint: t.upload.endpoint,
    headers: { "x-signature": t.upload.signature, apikey: t.upload.anonKey },
    metadata: { bucketName: t.upload.bucket, objectName: t.upload.objectName, contentType: mime, cacheControl: "3600" },
    chunkSize: 6 * 1024 * 1024,
    retryDelays: [0, 500, 1500],
    removeFingerprintOnSuccess: true,
    ...extra,
  };
}
const uploadAll = (data: Buffer, opts: tus.UploadOptions) =>
  new Promise<string>((ok, bad) => {
    const u = new tus.Upload(data, { ...opts, onError: bad, onSuccess: () => ok(u.url!) });
    u.start();
  });

async function register(token: string, name: string, size: number, mime: string, requirementIds: string[] = []) {
  const r = await api(token, "/uploads", { body: { name, size, mime, requirementIds } });
  assert.equal(r.status, 201, `register ${name}: ${JSON.stringify(r.body)}`);
  return r.body as unknown as Target;
}
async function complete(token: string, mediaId: string) {
  return api(token, `/uploads/${mediaId}/complete`, { method: "POST" });
}
const sha = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");
async function stored(path: string) {
  const d = await sb.storage.from("media").download(path);
  if (d.error) throw d.error;
  return Buffer.from(await d.data.arrayBuffer());
}
function worker() {
  const out = execFileSync("npx", ["tsx", "apps/worker/src/index.ts", "--once"], { env: { ...process.env, WORKER_DIR: resolve(".worker-e2e") }, encoding: "utf8", timeout: 900_000 });
  return out.trim().split("\n").filter((l) => l.startsWith("[worker]"));
}

const editor = await ensureEditor(sb);
const assocIds: string[] = [];
for (const a of DEMO_ASSOCIATIONS) assocIds.push(await ensureAssociation(sb, a, editor, FIX));
const A = await createDemoStory(sb, assocIds[0]!, editor);
const B = await createDemoStory(sb, assocIds[1]!, editor);
const req = (s: typeof A, type: string) => s.requirements.find((r) => r.shot_type === type)!;
log("story A", A.storyId, "story B", B.storyId);

const interview = await readFile(resolve(FIX, "interview-speech.mp4"));
const wide = await readFile(resolve(FIX, "broll-wide.mp4"));
const detail = await readFile(resolve(FIX, "broll-detail.mp4"));

let interviewTarget!: Target;
await check("interrupted interview upload resumes from the server's offset and arrives byte-identical", async () => {
  interviewTarget = await register(A.token, "interview-speech.mp4", interview.length, "video/mp4", [req(A, "medium-interview").id]);
  // 1. Start, and cut the connection once at least two 6 MB chunks are confirmed.
  let url = "";
  await new Promise<void>((ok, bad) => {
    const u: tus.Upload = new tus.Upload(interview, {
      ...tusOpts(interviewTarget, "video/mp4"),
      onError: bad,
      onSuccess: () => bad(new Error("upload finished before it could be interrupted")),
      onChunkComplete: (_c, sent) => {
        url = u.url!;
        if (sent >= 12 * 1024 * 1024) u.abort(false).then(ok, bad);
      },
    });
    u.start();
  });
  const head = await fetch(url, { method: "HEAD", headers: { "Tus-Resumable": "1.0.0", "x-signature": interviewTarget.upload.signature, apikey: interviewTarget.upload.anonKey } });
  const offset = Number(head.headers.get("upload-offset"));
  assert.ok(offset > 0 && offset < interview.length, `server offset after interruption: ${offset}`);
  // 2. Finishing too early is refused, not silently accepted.
  const early = await complete(A.token, interviewTarget.mediaId);
  assert.equal(early.status, 409, "completing a half-uploaded file must be refused");
  // 3. A re-signed target (what the phone asks for after a 401/403 or a reload) resumes at the same URL.
  const resign = await api(A.token, `/uploads/${interviewTarget.mediaId}/sign`, { method: "POST" });
  assert.equal(resign.status, 200, JSON.stringify(resign.body));
  let firstOffset = -1;
  await uploadAll(interview, {
    ...tusOpts({ ...interviewTarget, upload: resign.body.upload }, "video/mp4"),
    uploadUrl: url,
    onProgress: (sent) => { if (firstOffset < 0) firstOffset = sent; },
  });
  assert.ok(firstOffset >= offset, `resume started at ${firstOffset}, expected ≥ ${offset} (no re-upload from zero)`);
  const done = await complete(A.token, interviewTarget.mediaId);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const back = await stored(interviewTarget.upload.objectName);
  assert.equal(sha(back), sha(interview), "stored bytes differ from the original");
  return `cut at ${(offset / 1048576).toFixed(0)} MB of ${(interview.length / 1048576).toFixed(0)} MB; resumed at ${(firstOffset / 1048576).toFixed(0)} MB; sha256 match`;
});

await check("missing essential shot: 'I've finished' names exactly what is still needed and starts nothing", async () => {
  const r = await api(A.token, "/submit", { body: { consent: true } });
  assert.equal(r.status, 200);
  assert.equal(r.body.started, false);
  assert.ok(r.body.missing.length >= 1, JSON.stringify(r.body));
  const { count } = await sb.from("jobs").select("id", { count: "exact", head: true }).eq("story_id", A.storyId).eq("kind", "first-cut");
  assert.equal(count, 0);
  return `missing: ${r.body.missing.join(" | ")}`;
});

await check("submission without processing consent is refused", async () => {
  const r = await api(A.token, "/submit", { body: {} });
  assert.equal(r.status, 400);
});

const bulk: Target[] = [];
await check("bulk upload without choosing a shot (B-roll) is accepted for automatic classification", async () => {
  for (const [name, data] of [["wide-site-establishing.mp4", wide], ["detail-closeup.mp4", detail]] as const) {
    const t = await register(A.token, name, data.length, "video/mp4");
    await uploadAll(data, tusOpts(t, "video/mp4"));
    assert.equal((await complete(A.token, t.mediaId)).status, 200);
    bulk.push(t);
  }
});

await check("unsupported file type and cross-story requirement ids are refused", async () => {
  const bad = await api(A.token, "/uploads", { body: { name: "run-me.sh", size: 10, mime: "text/x-sh" } });
  assert.equal(bad.status, 400);
  const cross = await api(A.token, "/uploads", { body: { name: "x.mp4", size: 10, mime: "video/mp4", requirementIds: [req(B, "medium-interview").id] } });
  assert.equal(cross.status, 400);
});

await check("one story's link cannot touch another story's media", async () => {
  const r = await api(B.token, `/uploads/${interviewTarget.mediaId}`, { method: "PATCH", body: { remove: true } });
  assert.equal(r.status, 404);
  const c = await complete(B.token, interviewTarget.mediaId);
  assert.equal(c.status, 404);
});

await check("automatic checks run in the worker and classify the bulk B-roll", async () => {
  const lines = worker();
  const { data: media } = await sb.from("media").select("original_name, status, role, classification, check_report").eq("story_id", A.storyId);
  for (const m of media ?? []) assert.equal(m.status, "checked", `${m.original_name}: ${m.status} ${JSON.stringify(m.check_report)}`);
  const { data: links } = await sb.from("media_requirements").select("media_id, shot_requirements(shot_type)").in("media_id", bulk.map((b) => b.mediaId));
  const types = (links ?? []).map((l: any) => l.shot_requirements.shot_type);
  assert.ok(types.includes("wide-establishing"), `bulk wide clip linked to: ${types.join(",")}`);
  return `${lines.length} worker log lines; bulk clips linked to ${types.join(", ")}`;
});

let firstJob = "";
await check("'I've finished' starts exactly one first cut, and pressing it again does not start another", async () => {
  const a = await api(A.token, "/submit", { body: { consent: true } });
  assert.equal(a.body.started, true, JSON.stringify(a.body));
  const b = await api(A.token, "/submit", { body: { consent: true } });
  assert.equal(b.body.started, false);
  assert.equal(b.body.alreadyRunning, true);
  const { data } = await sb.from("jobs").select("id").eq("story_id", A.storyId).eq("kind", "first-cut");
  assert.equal(data?.length, 1);
  firstJob = data![0]!.id;
});

await check("worker produces a private branded first cut, stored and recorded against the story", async () => {
  const t0 = Date.now();
  worker();
  const { data: job } = await sb.from("jobs").select("status, last_error, result").eq("id", firstJob).single();
  assert.equal(job?.status, "done", `job ${job?.status}: ${job?.last_error}`);
  const { data: story } = await sb.from("stories").select("status").eq("id", A.storyId).single();
  assert.equal(story?.status, "first-cut-ready");
  const { data: renders } = await sb.from("renders").select("*").eq("story_id", A.storyId);
  assert.ok(renders?.length, "no renders row");
  const r = renders![0]!;
  const files = (r.report as { files: Record<string, string> }).files;
  for (const p of Object.values(files)) {
    const buf = await stored(p);
    assert.ok(buf.length > 100, `${p} is empty`);
  }
  const film = Object.entries(files).find(([k]) => k.endsWith(".mp4"))!;
  await import("node:fs/promises").then((fs) => fs.mkdir("/tmp/e2e-out", { recursive: true }));
  const local = `/tmp/e2e-out/${film[0]}`;
  await import("node:fs/promises").then(async (fs) => fs.writeFile(local, await stored(film[1])));
  const dur = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", local], { encoding: "utf8" }).trim();
  // The bucket is private: an unsigned public URL must not serve the film.
  const pub = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/public/media/${film[1]}`);
  assert.notEqual(pub.status, 200, "render is publicly readable");
  return `${Object.keys(files).join(", ")}; ${film[0]} ${Number(dur).toFixed(1)} s; method ${r.method ?? "?"}; ${((Date.now() - t0) / 1000).toFixed(0)} s in worker`;
});

await check("revoked and expired links stop working immediately", async () => {
  await sb.from("contributor_links").update({ revoked_at: new Date().toISOString() }).eq("id", A.linkId);
  assert.equal((await api(A.token, "/status")).status, 404);
  await sb.from("contributor_links").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", B.linkId);
  assert.equal((await api(B.token, "/status")).status, 404);
  // The contributor page answers with a friendly "ask for a new link" message and reveals nothing about the story.
  const page = await (await fetch(`${APP}/c/${B.token}`)).text();
  assert.match(page, /expired/);
  assert.doesNotMatch(page, /Illustrative member story|interview/i);
  assert.equal((await api("not-a-token", "/status")).status, 404);
});

console.log(JSON.stringify({ storyA: A.storyId, storyB: B.storyId, results }, null, 2));
process.exit(results.every((r) => r.ok) ? 0 : 1);
