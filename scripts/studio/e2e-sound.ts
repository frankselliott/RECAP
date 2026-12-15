/**
 * Voiceover and music, end to end against a RUNNING local stack (local Supabase + `next start` + the worker in --once mode).
 * SYNTHETIC fixtures only (computer voice, test tones).
 *
 *   npx tsx scripts/studio/e2e-sound.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { APP, api, complete, deliver, stored, tusOpts, uploadAll, worker, type Target } from "./client.ts";
import { admin, createDemoStory, DEMO_ASSOCIATIONS, ensureAssociation, ensureEditor } from "./seed.ts";

const FIX = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
const TMP = resolve(".worker-e2e/sound-fixtures");
const sb = admin();
const results: { check: string; ok: boolean; detail?: string }[] = [];
async function check(name: string, fn: () => Promise<string | void>) {
  try {
    const d = await fn();
    results.push({ check: name, ok: true, detail: d || undefined });
    console.log("• PASS", name, d ?? "");
  } catch (e) {
    results.push({ check: name, ok: false, detail: String(e instanceof Error ? e.message : e) });
    console.log("• FAIL", name, e);
  }
}

await mkdir(TMP, { recursive: true });
const ff = (args: string[]) => execFileSync("ffmpeg", ["-hide_banner", "-y", "-v", "error", ...args]);
// Voiceover: the computer voice from the fixture interview, sound only. Music: a short tone (it must loop).
ff(["-ss", "0.5", "-t", "4", "-i", resolve(FIX, "interview-speech.mp4"), "-vn", "-ac", "1", "-c:a", "aac", resolve(TMP, "vo-opening.m4a")]);
ff(["-f", "lavfi", "-i", "sine=frequency=262:duration=6:sample_rate=44100", "-ac", "2", "-c:a", "libmp3lame", resolve(TMP, "music.mp3")]);

const editor = await ensureEditor(sb);
const assoc = await ensureAssociation(sb, DEMO_ASSOCIATIONS[0]!, editor, FIX);
const s = await createDemoStory(sb, assoc, editor, { voiceover: true, music: true }, 21, "Illustrative: voiceover and music");
const req = (t: string) => s.requirements.find((r) => r.shot_type === t)!;

async function sendSound(name: string, mime: string, extra: Record<string, unknown>) {
  const data = await readFile(resolve(TMP, name));
  const r = await api(s.token, "/uploads", { body: { name, size: data.length, mime, ...extra } });
  if (r.status !== 201) return r;
  const t = r.body as unknown as Target;
  await uploadAll(data, tusOpts(t, mime));
  const c = await complete(s.token, t.mediaId);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  return r;
}

await check("the brief carries a voiceover script from the commissioner's words", async () => {
  const { data } = await sb.from("briefs").select("content").eq("story_id", s.storyId).single();
  const vo = (data!.content as { voiceover?: { opening: string; closing: string } }).voiceover;
  assert.ok(vo?.opening && vo.closing, "no voiceover script");
  assert.match(vo.opening, /rooftop solar/);
  return vo.opening;
});

await check("the upload page shows the script and the voiceover and music slots", async () => {
  const html = await (await fetch(`${APP}/c/${s.token}`)).text();
  for (const id of ["sound-section", "vo-script-opening", "vo-script-closing", "music-slot"]) assert.ok(html.includes(`data-testid="${id}"`), `missing ${id}`);
});

await check("music needs the right-to-use confirmation; audio only for sound slots", async () => {
  assert.equal((await sendSound("music.mp3", "audio/mpeg", { role: "music" })).status, 400);
  const wrong = await api(s.token, "/uploads", { body: { name: "clip.mp4", size: 1000, mime: "video/mp4", role: "voiceover", part: "opening" } });
  assert.equal(wrong.status, 400);
  assert.equal((await sendSound("music.mp3", "audio/mpeg", { role: "music", rightsConfirmed: true })).status, 201);
  assert.equal((await sendSound("vo-opening.m4a", "audio/mp4", { role: "voiceover", part: "opening" })).status, 201);
});

// A link that points at this machine must never be fetched; the uploaded file wins anyway.
await sb.from("stories").update({ music_url: "https://localhost/track.mp3" }).eq("id", s.storyId);

let report: { sound?: { voiceover: Array<{ part: string; captions: string }>; music?: unknown; skipped: unknown[] }; files: Record<string, string>; status: string } | undefined;
await check("first cut opens with the voiceover and has music under it", async () => {
  await deliver(s.token, "interview.mp4", await readFile(resolve(FIX, "interview-speech.mp4")), [req("medium-interview").id]);
  await deliver(s.token, "wide.mp4", await readFile(resolve(FIX, "broll-wide.mp4")), [req("wide-establishing").id]);
  await worker();
  const { data: sound } = await sb.from("media").select("role, status, description").eq("story_id", s.storyId).in("role", ["voiceover", "music"]);
  assert.deepEqual((sound ?? []).map((m) => m.status).sort(), ["checked", "checked"], JSON.stringify(sound));
  assert.equal((await api(s.token, "/submit", { body: { consent: true } })).body.started, true);
  await worker();
  const { data } = await sb.from("renders").select("report").eq("story_id", s.storyId).order("version", { ascending: false }).limit(1).single();
  report = data!.report as typeof report;
  assert.equal(report!.status, "rendered", JSON.stringify(report).slice(0, 500));
  assert.equal(report!.sound?.voiceover.length, 1);
  assert.equal(report!.sound?.voiceover[0]!.part, "opening");
  assert.ok(report!.sound?.music, "music not used");
  const edl = JSON.parse((await stored(sb, report!.files["edl.json"]!)).toString()) as { tracks: { dialogue: Array<{ id: string; timelineStart: number }>; music: unknown[]; video: Array<{ assetId?: string; timelineStart: number; role: string }> }; assets: Array<{ id: string; kind: string }> };
  const first = [...edl.tracks.dialogue].sort((a, b) => a.timelineStart - b.timelineStart)[0]!;
  assert.match(first.id, /^vo-/, "film doesn't open with the voiceover");
  assert.equal(edl.tracks.music.length, 1);
  const opening = edl.tracks.video.find((v) => v.timelineStart === first.timelineStart)!;
  const kind = edl.assets.find((a) => a.id === opening.assetId)?.kind;
  assert.ok(opening.role === "title-card" || kind === "broll", `voiceover over ${opening.role}/${kind}`);
  return `voiceover captions from ${report!.sound!.voiceover[0]!.captions}`;
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
