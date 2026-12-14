/**
 * Provider failure and recovery against the running local stack (real providers, bad credentials):
 *   1. Transcription provider rejects the request → after the last attempt the story says so in plain
 *      language, the footage is untouched, and no credential appears in any message.
 *   2. An editor presses "Try the first cut again" (no new uploads).
 *   3. The AI planner fails (bad Anthropic key) → the rule-based draft is made with a note, instead of failing.
 *
 *   npx tsx scripts/studio/e2e-failures.ts
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { APP, api, deliver, worker } from "./client.ts";
import { admin, createDemoStory, DEMO_ASSOCIATIONS, DEMO_EDITOR, ensureAssociation, ensureEditor } from "./seed.ts";

const FIX = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
const FAKE_OPENAI = "sk-e2e-invalid-key-0000000000000000";
const FAKE_ANTHROPIC = "sk-ant-e2e-invalid-key-0000000000";
const sb = admin();
const results: boolean[] = [];
async function check(name: string, fn: () => Promise<string | void>) {
  try {
    const d = await fn();
    results.push(true);
    console.log("• PASS", name, d ?? "");
  } catch (e) {
    results.push(false);
    console.log("• FAIL", name, e);
  }
}
const workerWith = async (env: Record<string, string>) => {
  const { stdout, stderr } = await promisify(execFile)("npx", ["tsx", "apps/worker/src/index.ts", "--once"], { env: { ...process.env, WORKER_DIR: resolve(".worker-e2e"), ...env }, encoding: "utf8", timeout: 900_000, maxBuffer: 1 << 25 });
  return stdout + stderr;
};

const ed = await ensureEditor(sb);
const a = await ensureAssociation(sb, DEMO_ASSOCIATIONS[1]!, ed, FIX);
const S = await createDemoStory(sb, a, ed, {}, 1, "Illustrative: provider failure and recovery");
const req = (t: string) => S.requirements.find((r) => r.shot_type === t)!;
await deliver(S.token, "interview.mp4", await readFile(resolve(FIX, "interview-speech-b.mp4")), [req("medium-interview").id]);
await deliver(S.token, "wide.mp4", await readFile(resolve(FIX, "broll-wide.mp4")), [req("wide-establishing").id]);
await worker();
assert.equal((await api(S.token, "/submit", { body: { consent: true } })).body.started, true);
const { count: mediaBefore } = await sb.from("media").select("id", { count: "exact", head: true }).eq("story_id", S.storyId);
await sb.from("jobs").update({ max_attempts: 1 }).eq("story_id", S.storyId).eq("kind", "first-cut");

let log = "";
await check("transcription provider rejects the key: the story fails clearly, no credential is shown", async () => {
  log = await workerWith({ TRANSCRIPTION_PROVIDER: "openai-whisper-1", OPENAI_API_KEY: FAKE_OPENAI, PLANNER: "rule-based" });
  const { data: st } = await sb.from("stories").select("status, next_action").eq("id", S.storyId).single();
  assert.equal(st!.status, "failed", JSON.stringify(st));
  const { data: job } = await sb.from("jobs").select("last_error").eq("story_id", S.storyId).eq("kind", "first-cut").single();
  for (const text of [st!.next_action ?? "", job!.last_error ?? "", log]) assert.ok(!text.includes(FAKE_OPENAI.slice(8)), "credential leaked");
  return st!.next_action ?? "";
});

await check("an editor tries again from the story page; nothing is uploaded again", async () => {
  const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");
  const b = await chromium.launch();
  const p = await (await b.newContext()).newPage();
  await p.goto(`${APP}/sign-in`);
  await p.fill('input[name="email"]', DEMO_EDITOR.email);
  await p.fill('input[name="password"]', DEMO_EDITOR.password);
  await Promise.all([p.waitForURL(`${APP}/`), p.click('button:has-text("Sign in")')]);
  await p.goto(`${APP}/stories/${S.storyId}`);
  await p.getByTestId("failed-banner").waitFor();
  await Promise.all([p.waitForLoadState("networkidle"), p.click('button:has-text("Try the first cut again")')]);
  await b.close();
  const { data: st } = await sb.from("stories").select("status").eq("id", S.storyId).single();
  assert.equal(st!.status, "first-cut-running");
});

await check("the AI planner fails (bad Anthropic key): the rule-based draft is made, with a note saying why", async () => {
  log = await workerWith({ TRANSCRIPTION_PROVIDER: "local-whisper", ANTHROPIC_API_KEY: FAKE_ANTHROPIC, PLANNER: "" });
  const { data: st } = await sb.from("stories").select("status").eq("id", S.storyId).single();
  assert.equal(st!.status, "first-cut-ready", log.slice(-800));
  const { data: r } = await sb.from("renders").select("report").eq("story_id", S.storyId).single();
  const planner = (r!.report as { planner: { planner: string; editorNotes: string[] } }).planner;
  assert.equal(planner.planner, "rule-based");
  assert.match(planner.editorNotes[0]!, /AI selection was unavailable/);
  assert.ok(!JSON.stringify(r!.report).includes(FAKE_ANTHROPIC.slice(8)) && !log.includes(FAKE_ANTHROPIC.slice(8)), "credential leaked");
  const { count } = await sb.from("media").select("id", { count: "exact", head: true }).eq("story_id", S.storyId);
  assert.equal(count, mediaBefore);
  return planner.editorNotes[0]!.slice(0, 140);
});

console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
