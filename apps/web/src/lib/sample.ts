import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * The public sample story. It reads only the static snapshot that scripts/studio/snapshot-sample.cjs
 * took from the live open demo (apps/web/public/sample/<slug>/). It never touches the database,
 * private storage or the worker, so a visitor can't reach private footage or start any processing.
 *
 * The snapshot holds what the app produced. CURATED below holds what a person added: where each
 * received file shows in the cut (chosen by watching the film), the footage credits, and the notes
 * from the review of 15 December 2026.
 */
export const SAMPLE_SLUG = "solar-pump-technicians";
export const sampleFile = (name: string) => `/sample/${SAMPLE_SLUG}/${name}`;

export interface SampleSnapshot {
  snapshotOf: string;
  takenAt: string;
  title: string;
  association: string;
  country: string;
  summary: string;
  centralQuestion: string;
  whyItMatters: string;
  angle: string;
  questions: string[];
  shotsNeeded: Array<{ n: number; title: string; whatToFilm: string; priority: "essential" | "if-time" }>;
  shotStatus: Array<{ title: string; status: string; received: boolean }>;
  factsToCheck: string[];
  unknowns: string[];
  safety: string[];
  files: string[];
  contributor: string;
  cut: {
    label: string;
    method: string;
    question: string;
    angle: string;
    speaker: { name: string | null; role: string | null };
    endCard: { title: string | null; subtitle: string | null };
    excerpts: Array<{ n: number; filmAt: number; lengthSec: number; purpose: string; text: string }>;
    editorNotes: string[];
    checks: string[];
    versions: string[];
    signOff: string[];
    soundSec: number;
    pictureSec: number;
    webCopyTrimmedAtSec: number | null;
  };
  files_: { film16x9: string; film9x16: string | null };
}

/** What each received file is, which shot it fills, and a moment where it appears in this cut. */
export const RECEIVED: Array<{ file: string; shot: string; what: string; at: number | null; still: string | null }> = [
  { file: "rafiqul-interview.mp4", shot: "Interview (waist up)", what: "The interview, seven questions answered. The picture is stand-in drone footage, not the speaker", at: 3.5, still: "file-rafiqul-interview.jpg" },
  { file: "pump-water-into-channel.mp4", shot: "People at work", what: "Water from the pump running into a field channel", at: 43, still: "file-pump-water-into-channel.jpg" },
  { file: "pump-solar-panels.mp4", shot: "The equipment or installation", what: "Solar panels over the crop, from the air", at: 36, still: "file-pump-solar-panels.jpg" },
  { file: "paddy-fields-wide.mp4", shot: "Wide shot of the place", what: "Rice fields from above. Not used in this cut", at: null, still: null },
  { file: "technician-hands-detail.mp4", shot: "Close detail", what: "A technician's hands at work on a motor", at: 26, still: "file-technician-hands-detail.jpg" },
  { file: "farmers-harvest.mp4", shot: "Surroundings", what: "A farmer carrying the harvest", at: 67, still: "file-farmers-harvest.jpg" },
];

/** Found by watching the first cut frame by frame on 15 December 2026. */
export const REVIEW_NOTES: Array<{ at: number | null; note: string; action: string }> = [
  {
    at: 15,
    note: "The stand-in aerial clip under the interview ends on its filmmaker's YouTube “Subscribe” screen.",
    action: "Replace the picture here. The sound stays the same.",
  },
  {
    at: 73,
    note: "The picture stops about 19 seconds before the sound ends, so the advice line and the closing card are never seen.",
    action: "Make version 2. This was a fault in how films were put together; it is now fixed and checked on every film.",
  },
  {
    at: 30,
    note: "“Three months” of training is a figure the brief didn't include.",
    action: "Confirm it with the association before approval, or cut it.",
  },
];

/** Openly licensed stand-in footage used in this story (from docs/DEMO-FOOTAGE.md on the hosted build). */
export const CREDITS: Array<{ title: string; url: string; licence: string; author: string; usedFor: string }> = [
  { title: "Cinematic BANGLADESH in 4K - DJI Mini 2 - Part 1", url: "https://commons.wikimedia.org/wiki/File:Cinematic_BANGLADESH_in_4K_-_DJI_Mini_2_-_Part_1.webm", licence: "CC BY 3.0", author: "Nishaan Ahmed", usedFor: "Rice fields, rivers and aerials under the interview" },
  { title: "Video of a tube-well in Chugawan village, Moga, Punjab, India", url: "https://commons.wikimedia.org/wiki/File:Video_of_a_tube-well_in_Chugawan_village,_Moga_tehsil,_Moga_district,_Punjab,_India,_19_April_2023.webm", licence: "CC BY-SA 4.0", author: "MaplesyrupSushi", usedFor: "Water into a field channel (India, stand-in)" },
  { title: "Agrivoltaics pilot plant at Heggelbach Farm in Germany 01", url: "https://commons.wikimedia.org/wiki/File:Agrivoltaics_pilot_plant_at_Heggelbach_Farm_in_Germany_01.webm", licence: "CC0", author: "Tobi Kellner", usedFor: "Solar panels over crops (Germany, stand-in)" },
  { title: "Electrician", url: "https://commons.wikimedia.org/wiki/File:Electrician.webm", licence: "CC BY-SA 4.0", author: "daSupremo", usedFor: "A technician's hands (Ghana, stand-in)" },
  { title: "Harvesting the First Crop of Baishakh Festival", url: "https://commons.wikimedia.org/wiki/File:Harvesting_the_First_Crop_of_Baishakh_Festival.webm", licence: "CC BY-SA 4.0", author: "ZahidTushar", usedFor: "A farmer at harvest" },
];

// `next build apps/web` from the repository root runs with the root as cwd, so look in both places.
const dir = () => [join(process.cwd(), "public"), join(process.cwd(), "apps", "web", "public")].map((p) => join(p, "sample", SAMPLE_SLUG)).find((d) => existsSync(d)) ?? join(process.cwd(), "public", "sample", SAMPLE_SLUG);

export async function loadSample(): Promise<SampleSnapshot | null> {
  try {
    return JSON.parse(await readFile(join(dir(), "snapshot.json"), "utf8")) as SampleSnapshot;
  } catch {
    return null;
  }
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const PURPOSE: Record<string, string> = { opening: "Opening", context: "Before", challenge: "Challenge", explanation: "The work", outcome: "What changed", advice: "Advice", evidence: "Evidence" };
