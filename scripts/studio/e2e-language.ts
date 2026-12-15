/**
 * Story language end to end (local stack). The interview is in English, the story is made in Vietnamese:
 * captions come out translated and marked for checking. Run with TRANSLATOR=fake (no AI account needed).
 *
 *   TRANSLATOR=fake npx tsx scripts/studio/e2e-language.ts
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { api, deliver, stored, worker } from "./client.ts";
import { admin, createDemoStory, DEMO_ASSOCIATIONS, ensureAssociation, ensureEditor } from "./seed.ts";

assert.equal(process.env.TRANSLATOR, "fake", "run with TRANSLATOR=fake");
const FIX = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
const sb = admin();
let failed = 0;
async function check(name: string, fn: () => Promise<string | void>) {
  try {
    console.log("• PASS", name, (await fn()) ?? "");
  } catch (e) {
    failed++;
    console.log("• FAIL", name, e);
  }
}

const editor = await ensureEditor(sb);
const assoc = await ensureAssociation(sb, DEMO_ASSOCIATIONS[0]!, editor, FIX);
const s = await createDemoStory(sb, assoc, editor, { storyLanguage: "vi", interviewLanguage: "en" }, 21, "Illustrative: a story made in Vietnamese");
const req = (t: string) => s.requirements.find((r) => r.shot_type === t)!;

await check("the brief says the finished story is in Vietnamese and flags the translation", async () => {
  const { data } = await sb.from("briefs").select("content").eq("story_id", s.storyId).single();
  const b = data!.content as { proposedOutputs: string[]; uncertainties: string[] };
  assert.match(b.proposedOutputs.join(" "), /Finished story in Vietnamese/);
  assert.match(b.uncertainties.join(" "), /machine-translated/);
});

await check("captions come out in the story's language, marked as machine translations", async () => {
  await deliver(s.token, "interview.mp4", await readFile(resolve(FIX, "interview-speech.mp4")), [req("medium-interview").id]);
  await deliver(s.token, "wide.mp4", await readFile(resolve(FIX, "broll-wide.mp4")), [req("wide-establishing").id]);
  await worker();
  assert.equal((await api(s.token, "/submit", { body: { consent: true } })).body.started, true);
  await worker();
  const { data } = await sb.from("renders").select("report").eq("story_id", s.storyId).single();
  const rep = data!.report as { status: string; files: Record<string, string>; captions?: { language: string; translated: number; note?: string } };
  assert.equal(rep.status, "rendered");
  assert.equal(rep.captions?.language, "vi");
  assert.ok((rep.captions?.translated ?? 0) > 0, JSON.stringify(rep.captions));
  const srt = (await stored(sb, rep.files["landscape-16x9.srt"]!)).toString();
  assert.match(srt, /\[vi\]/);
  return rep.captions!.note;
});

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
