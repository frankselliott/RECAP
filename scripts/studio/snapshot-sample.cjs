#!/usr/bin/env node
/**
 * Snapshot one story from the live open demo into the public sample (apps/web/public/sample/<slug>/).
 *
 *   node scripts/studio/snapshot-sample.cjs <base-url> <story-id> <slug>
 *
 * It reads the story and review pages exactly as any visitor to the open demo sees them (read-only:
 * it opens <details> and reads text, and never presses a button), downloads the latest films, makes
 * small web copies with FFmpeg and writes snapshot.json. The public sample page then reads only these
 * static files, so a visitor to /sample can never reach the database, private storage or the worker.
 *
 * Re-run it after the editor makes a new version on the live site, then rebuild the web app.
 * Needs Playwright (preinstalled in the cloud sandbox) and FFmpeg.
 */
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const { mkdirSync, writeFileSync, rmSync } = require("node:fs");
const { join, resolve } = require("node:path");

const [base, storyId, slug] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
// --trim-to-picture: if the picture ends before the sound (the old render fault), cut the web copy
// where the picture ends instead of showing a frozen frame. snapshot.json records that it did.
const trimToPicture = process.argv.includes("--trim-to-picture");
// --still=<name>@<seconds>: also save a still of the film at that moment as <name>.jpg (used to show
// where each received file appears in the cut; the moments are chosen by a person watching the film).
const stills = process.argv.filter((a) => a.startsWith("--still=")).map((a) => a.slice(8).split("@")).map(([name, at]) => ({ name, at: Number(at) })).filter((x) => /^[a-z0-9-]+$/.test(x.name) && x.at >= 0);
if (!base || !/^[0-9a-f-]{36}$/.test(storyId ?? "") || !/^[a-z0-9-]+$/.test(slug ?? "")) {
  console.error("usage: snapshot-sample.cjs <base-url> <story-id> <slug>");
  process.exit(1);
}
const out = resolve(__dirname, "../../apps/web/public/sample", slug);
mkdirSync(out, { recursive: true });

/** Split the page text into the lines between two headings. */
const between = (lines, start, ends) => {
  const i = lines.findIndex((l) => l === start);
  if (i < 0) return [];
  const rest = lines.slice(i + 1);
  const j = rest.findIndex((l) => ends.includes(l));
  return (j < 0 ? rest : rest.slice(0, j)).filter(Boolean);
};
const tcToSec = (tc) => {
  const [h, m, s, f] = tc.split(":").map(Number);
  return h * 3600 + m * 60 + s + f / 25;
};

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();

  // ---- the story page: brief, shots, footage received
  await page.goto(`${base}/stories/${storyId}`, { waitUntil: "networkidle" });
  await page.$$eval("details", (ds) => ds.forEach((d) => (d.open = true)));
  const story = (await page.innerText("main")).split("\n").map((l) => l.trim());
  const title = await page.innerText("main h1");
  const kicker = story[0]; // STORY 9F59 · BANGLADESH · SPD ENERGY · ILLUSTRATIVE
  const [, country, association] = kicker.split(" · ");
  const summaryIdx = story.findIndex((l) => /^Brief · /.test(l));
  const summary = story.slice(summaryIdx + 1).find(Boolean);
  const field = (name) => story[story.findIndex((l) => l === name) + 1];
  const shotsNeeded = [];
  const parseShots = (block, priority) => {
    for (let k = 0; k < block.length - 2; k++) if (/^\d\d$/.test(block[k])) shotsNeeded.push({ n: Number(block[k]), title: block[k + 1], whatToFilm: block[k + 2], priority });
  };
  const needHead = story.find((l) => /SHOTS WE NEED$/.test(l));
  parseShots(between(story, needHead, ["INTERVIEW QUESTIONS"]), "essential");
  parseShots(between(story, "IF THERE'S TIME", ["Facts to check"]), "if-time");
  const questions = between(story, "INTERVIEW QUESTIONS", ["IF THERE'S TIME"]).filter((l) => !/^\d\d$/.test(l));
  const factsToCheck = between(story, "Facts to check", ["Still unknown"]);
  const unknowns = between(story, "Still unknown", ["Safety and permissions"]);
  const safety = between(story, "Safety and permissions", ["Printable brief"]);
  const footageBlock = between(story, story.find((l) => /^Footage · /.test(l)), ["Files received"]);
  const shotStatus = [];
  for (let k = 0; k < footageBlock.length - 2; k++) {
    if (footageBlock[k] === "✓" || footageBlock[k] === "○") shotStatus.push({ title: footageBlock[k + 1], status: footageBlock[k + 2], received: footageBlock[k] === "✓" });
  }
  const files = between(story, "Files received", [story.find((l) => /^Links sent/.test(l))]);
  const contributor = (story[story.findIndex((l) => /^Links sent/.test(l)) + 1] ?? "").split(" · ")[0];

  // ---- the review page: film, running order, editor notes, fact check, sign-off
  await page.goto(`${base}/stories/${storyId}/review`, { waitUntil: "networkidle" });
  await page.$$eval("details", (ds) => ds.forEach((d) => (d.open = true)));
  const review = (await page.innerText("main")).split("\n").map((l) => l.trim());
  const captions = await page.$$eval("textarea[id^=text-]", (ts) => ts.map((t) => t.value));
  const inputs = Object.fromEntries(await page.$$eval("input[name]", (is) => is.map((i) => [i.name, i.value])));
  const speakerKey = Object.keys(inputs).find((k) => k.startsWith("speaker-"));
  const roleKey = Object.keys(inputs).find((k) => k.startsWith("role-"));
  const excerpts = [];
  for (let k = 0; k < review.length - 3; k++) {
    if (/^\d\d$/.test(review[k]) && /^\d\d:\d\d:\d\d:\d\d$/.test(review[k + 1]) && /^\d\d:\d\d:\d\d:\d\d$/.test(review[k + 2])) {
      excerpts.push({ n: Number(review[k]), filmAt: tcToSec(review[k + 1]), lengthSec: tcToSec(review[k + 2]), purpose: review[k + 3].toLowerCase(), text: captions[excerpts.length] ?? "" });
    }
  }
  const aim = between(review, "What this cut is aiming for", ["Versions"]);
  const question = (aim.find((l) => l.startsWith("Question: ")) ?? "").replace("Question: ", "");
  const angle = (aim.find((l) => l.startsWith("Angle: ")) ?? "").replace("Angle: ", "");
  const editorNotes = aim.filter((l) => !l.startsWith("Question: ") && !l.startsWith("Angle: "));
  const versions = between(review, "Versions", ["Check before sign-off", "SIGN-OFF"]);
  const checks = between(review, "Check before sign-off", ["SIGN-OFF"]).filter((l) => l !== "Confirm" && l !== "Figures in the film that differ from the brief or go beyond it.");
  const signOff = between(review, "SIGN-OFF", ["Note"]).filter((l) => !/^Nobody at/.test(l));
  const method = review.find((l) => /^(Quotes chosen|Story Studio chose these sentences)/.test(l) || /^(AI is off|For this version, sentences)/.test(l)) ?? "";

  const film = await page.$eval("video", (v) => v.currentSrc || v.src);
  const vertical = await page.$$eval("a", (as) => as.find((a) => /vertical/.test(a.textContent ?? ""))?.href ?? null);
  await browser.close();

  // ---- media: web copies small enough for a phone on a slow connection
  const tmp = join(out, ".download");
  mkdirSync(tmp, { recursive: true });
  const get = (url, name) => execFileSync("curl", ["-sfL", "-o", join(tmp, name), url]);
  get(film, "landscape.mp4");
  if (vertical) get(vertical, "vertical.mp4");
  const ff = (args) => execFileSync("ffmpeg", ["-nostdin", "-hide_banner", "-v", "error", "-y", ...args]);
  const probe = (f, stream) => Number(execFileSync("ffprobe", ["-v", "error", "-select_streams", stream, "-show_entries", "stream=duration", "-of", "csv=p=0", f]).toString().trim());
  const land = join(tmp, "landscape.mp4");
  const pictureSec = probe(land, "v:0");
  const soundSec = probe(land, "a:0");
  const trimmed = trimToPicture && pictureSec < soundSec - 0.5;
  const cut = trimmed ? ["-t", String(pictureSec)] : [];
  // About 0.8 Mbit/s: a 90-second film is under 10 MB, so it starts quickly on a phone.
  ff(["-i", land, ...cut, "-vf", "scale=960:-2", "-c:v", "libx264", "-preset", "slow", "-crf", "29", "-maxrate", "900k", "-bufsize", "1800k", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", join(out, "film-16x9.mp4")]);
  if (vertical) ff(["-i", join(tmp, "vertical.mp4"), ...cut, "-vf", "scale=540:-2", "-c:v", "libx264", "-preset", "slow", "-crf", "29", "-maxrate", "800k", "-bufsize", "1600k", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", join(out, "film-9x16.mp4")]);
  ff(["-ss", "2", "-i", land, "-frames:v", "1", "-vf", "scale=1280:-2", "-q:v", "3", join(out, "poster.jpg")]);
  // A still for every excerpt, from the middle of where it plays, and a poster.
  for (const ex of excerpts) {
    if (ex.filmAt + 1 > pictureSec) continue; // no picture there (see the warning below)
    const t = Math.min(pictureSec - 2, ex.filmAt + Math.min(3, ex.lengthSec / 2));
    ff(["-ss", String(t), "-i", land, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", join(out, `excerpt-${ex.n}.jpg`)]);
  }
  for (const st of stills) ff(["-ss", String(st.at), "-i", land, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", join(out, `${st.name}.jpg`)]);
  rmSync(tmp, { recursive: true, force: true });

  const snapshot = {
    snapshotOf: `${base}/stories/${storyId}`,
    takenAt: new Date().toISOString(),
    title,
    association,
    country,
    summary,
    centralQuestion: field("CENTRAL QUESTION"),
    whyItMatters: field("WHY IT MATTERS"),
    angle: field("ANGLE"),
    questions,
    shotsNeeded,
    shotStatus,
    factsToCheck,
    unknowns,
    safety,
    files,
    contributor,
    cut: {
      label: review[0].split(" · ").pop(),
      method,
      question,
      angle,
      speaker: { name: speakerKey ? inputs[speakerKey] : null, role: roleKey ? inputs[roleKey] : null },
      endCard: { title: inputs.ctaTitle ?? null, subtitle: inputs.ctaSubtitle ?? null },
      excerpts,
      editorNotes,
      checks,
      versions,
      signOff,
      soundSec,
      pictureSec,
      webCopyTrimmedAtSec: trimmed ? pictureSec : null,
    },
    files_: { film16x9: "film-16x9.mp4", film9x16: vertical ? "film-9x16.mp4" : null },
  };
  writeFileSync(join(out, "snapshot.json"), JSON.stringify(snapshot, null, 2) + "\n");
  console.log(`wrote ${out}/snapshot.json: ${excerpts.length} excerpts, ${files.length} files, picture ${pictureSec}s / sound ${soundSec}s`);
  if (pictureSec < soundSec - 0.5) console.warn(`warning: this film's picture ends ${(soundSec - pictureSec).toFixed(1)} s before its sound (the render fault fixed in the engine). Make a new version before publishing the sample.`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
