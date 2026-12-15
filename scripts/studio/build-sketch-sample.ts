/**
 * Builds the sketched version of the public sample film (/sample): hand-drawn storyboard scenes, the
 * original synthetic interview voice, and Story Studio's own assembler and renderer for the cut,
 * captions, name and end card. Nothing here is presented as real footage.
 *
 *   node scripts/studio/sketch/draw.cjs <work>           (rough.js drawings over <work>/bg stills)
 *   python3 scripts/studio/sketch/voice.py <work>        (Piper voice track + offsets.json)
 *   scripts/studio/sketch/make-clips.sh <work> <work>/voice/voice.wav
 *   npx tsx scripts/studio/build-sketch-sample.ts <work>
 *
 * Writes the web copies, poster and stills to apps/web/public/sample/solar-pump-technicians and
 * updates snapshot.json with where each answer and drawing falls in the new film.
 *
 * <work>/media must hold interview.mp4 (sketch + voice) and the b-roll scenes; see sketch/make-clips.sh.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assemble, probe, renderEdl, type Asset, type EditorialPlan } from "../../packages/engine/src/index.js";
import snapshot from "../../apps/web/public/sample/solar-pump-technicians/snapshot.json" with { type: "json" };

const work = process.argv[2] ?? "/tmp/sketch";
const media = join(work, "media");
const SCENES: Array<[string, Asset["kind"], string]> = [
  ["interview", "interview", "Sketch: the technician speaking (synthetic voice)"],
  ["paddy", "broll", "Sketch: rice fields from above"],
  ["panels", "broll", "Sketch: solar panels and the pump"],
  ["channel", "broll", "Sketch: water from the pump into a channel"],
  ["hands", "broll", "Sketch: hands servicing a pump motor"],
  ["harvest", "broll", "Sketch: a farmer carrying the harvest"],
  ["road", "broll", "Sketch: the technician on his motorbike"],
];

const assets: Asset[] = [];
for (const [id, kind, label] of SCENES) {
  const p = await probe(join(media, `${id}.mp4`));
  assets.push({ id, associationId: "spd-illustrative", kind, path: `${id}.mp4`, durationSec: p.durationSec, hasAudio: !!p.audio, width: p.video!.width, height: p.video!.height, label, illustrative: true });
}

const purpose = (p: string) => (p === "advice" ? "practical-advice" : p) as "opening";
// Where each answer sits in the voice track (written by sketch/voice.py).
const voiceAt = JSON.parse(readFileSync(join(work, "voice", "offsets.json"), "utf8")) as Array<{ n: number; in: number; out: number }>;
const ex = snapshot.cut.excerpts.map((e) => ({
  id: `ex${e.n}`,
  assetId: "interview",
  sourceIn: Math.max(0, voiceAt.find((v) => v.n === e.n)!.in - 0.05),
  sourceOut: voiceAt.find((v) => v.n === e.n)!.out + 0.1,
  purpose: purpose(e.purpose),
  transcript: e.text,
  language: "en",
}));

// Which drawing illustrates which words: chosen by hand, the way an editor would place B-roll.
const B = (id: string, assetId: string, excerpt: string, offsetSec: number, len: number, why: string) => ({ id, assetId, sourceIn: 0.5, sourceOut: 0.5 + len, supportsExcerptId: excerpt, offsetSec, purpose: why, natSound: false });
const broll = [
  B("b1", "road", "ex1", 6.2, 4.4, "On his motorbike from early morning"),
  B("b2", "panels", "ex1", 10.8, 3.6, "Checking the panels and the controllers"),
  B("b3", "paddy", "ex2", 0.6, 5.2, "Fields that diesel pumps used to water"),
  B("b4", "hands", "ex3", 6.0, 4.6, "The controller and finding faults"),
  B("b5", "panels", "ex3", 10.8, 3.8, "In the field, with the sun on your back"),
  B("b6", "panels", "ex4", 0.8, 4.2, "First I clean the panels"),
  B("b7", "hands", "ex4", 6.4, 4.4, "Cables, connections and the controller readings"),
  B("b8", "channel", "ex4", 11.6, 4.0, "If the water is not flowing like it should"),
  B("b9", "paddy", "ex5", 0.8, 4.4, "They don't worry about fuel anymore"),
  B("b10", "channel", "ex5", 6.2, 4.6, "He waters in the middle of the day"),
  B("b11", "harvest", "ex5", 9.4, 4.4, "He keeps his evenings for his family"),
  B("b12", "road", "ex6", 1.0, 3.2, "Good work, close to home"),
];

const plan: EditorialPlan = {
  storyId: "sample-solar-pump-technicians-sketch",
  associationId: "spd-illustrative",
  title: snapshot.title,
  brand: {
    id: "sample-neutral",
    version: 1,
    associationId: "spd-illustrative",
    displayName: "Illustrative sample (no association branding)",
    colours: { primary: "#1D1760", accent: "#00A780", text: "#FFFFFF", background: "#1D1760" },
    typography: { headingFont: "Carlito", bodyFont: "Carlito" },
    lowerThird: { style: "bar", position: "bottom-left" },
    captions: { style: "boxed", maxCharsPerLine: 38, maxLines: 2 },
    endCard: { durationSec: 4, showLogo: false },
    approvedTerminology: {},
  },
  output: { width: 1920, height: 1080, fps: 25, maxDurationSec: 180 },
  assets,
  speakers: [{ assetId: "interview", name: snapshot.cut.speaker.name ?? "Technician", role: snapshot.cut.speaker.role ?? undefined }],
  coldOpen: { assetId: "paddy", sourceIn: 0.5, sourceOut: 3.5, purpose: "Establish the place before anyone speaks" },
  excerpts: ex,
  broll,
  endCard: { title: snapshot.cut.endCard.title ?? "Solar pumps need trained local technicians.", subtitle: snapshot.cut.endCard.subtitle ?? undefined },
  disclosure: "Sketched sample · fictional technician · synthetic voice · backgrounds: openly licensed stills",
};

const OUT = "apps/web/public/sample/solar-pump-technicians";
const ff = (...args: string[]) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...args]);
let timeline: ReturnType<typeof assemble> | undefined;
for (const [shape, output] of [["16x9", { width: 1920, height: 1080 }], ["9x16", { width: 1080, height: 1920 }]] as const) {
  const edl = assemble({ ...plan, output: { ...plan.output, ...output } });
  timeline ??= edl;
  const r = await renderEdl(edl, { mediaRoot: media, outDir: join(work, "out", shape), preset: "medium", crf: 22 });
  console.log(shape, r.probe.durationSec, "s,", r.probe.video?.durationSec, "s of picture");
  // Web copy: small enough to start quickly on a phone.
  const width = shape === "16x9" ? 1280 : 720;
  ff("-i", r.videoPath, "-vf", `scale=${width}:-2`, "-c:v", "libx264", "-preset", "slow", "-crf", "27", "-maxrate", "1200k", "-bufsize", "2400k", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", join(OUT, `film-${shape}.mp4`));
  if (shape === "16x9") ff("-ss", "6", "-i", r.videoPath, "-frames:v", "1", "-vf", "scale=1280:-2", "-q:v", "4", join(OUT, "poster.jpg"));
}

// Where things fall in the new film, for the running order and "see it in the film".
const edl = timeline!;
const dlg = new Map(edl.tracks.dialogue.map((d) => [d.id, d] as const));
const firstUse: Record<string, number> = {};
for (const v of [...edl.tracks.video].sort((a, b) => a.timelineStart - b.timelineStart)) if (v.assetId && firstUse[v.assetId] === undefined && (v.role === "b-roll" || v.assetId === "interview")) firstUse[v.assetId] = Math.round((v.timelineStart + 0.5) * 10) / 10;
for (const [id] of SCENES) ff("-i", join(work, "png", `${id}_01.png`), "-vf", "scale=960:-2", "-q:v", "4", join(OUT, `sketch-${id}.jpg`));

const snap = structuredClone(snapshot) as typeof snapshot & Record<string, unknown>;
snap.cut.excerpts = snap.cut.excerpts.map((e) => {
  const d = [...dlg.values()].find((x) => x.transcript === e.text);
  return { ...e, filmAt: d ? Math.round(d.timelineStart * 100) / 100 : e.filmAt, lengthSec: d ? Math.round((d.sourceOut - d.sourceIn) * 100) / 100 : e.lengthSec };
});
snap.cut.soundSec = edl.durationSec;
snap.cut.pictureSec = edl.durationSec;
snap.cut.webCopyTrimmedAtSec = null;
(snap as Record<string, unknown>).sketch = { firstUse, builtWith: "scripts/studio/build-sketch-sample.ts" };
writeFileSync(join(OUT, "snapshot.json"), JSON.stringify(snap, null, 2) + "\n");
console.log("first use", firstUse);
