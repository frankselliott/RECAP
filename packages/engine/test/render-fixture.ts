import { join } from "node:path";
import { assemble } from "../src/assemble.js";
import { renderEdl } from "../src/render.js";
import { validateEdl } from "../src/validate.js";
import { fixtureAssets, fixturePlan, ROOT } from "./fixture-plan.js";
import { writeFile, mkdir } from "node:fs/promises";

const portrait = process.argv.includes("--portrait");
const assets = await fixtureAssets();
const plan = fixturePlan(assets, portrait ? { width: 1080, height: 1920, fps: 25, maxDurationSec: 90 } : undefined);
if (portrait) plan.storyId = "story-fixture-1-portrait";
const edl = assemble(plan);
const v = validateEdl(edl);
if (!v.ok) { console.error(v.issues); process.exit(1); }
const outDir = join(ROOT, "out", plan.storyId);
await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, "edl.json"), JSON.stringify(v.edl, null, 2));
const r = await renderEdl(v.edl, { mediaRoot: ROOT, outDir, preset: "veryfast" });
console.log(JSON.stringify({ video: r.videoPath, dur: r.probe.durationSec, edlDur: v.edl.durationSec, w: r.probe.video?.width, h: r.probe.video?.height, ms: r.elapsedMs }, null, 1));
