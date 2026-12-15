import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * The public sample story. It reads only the static snapshot that scripts/studio/snapshot-sample.cjs
 * took from the live open demo (apps/web/public/sample/<slug>/). It never touches the database,
 * private storage or the worker, so a visitor can't reach private footage or start any processing.
 *
 * The snapshot holds what the app produced: the brief, the questions, the chosen answers, the editor
 * notes. The film is a sketched version, drawn for this page and cut by Story Studio's own editor
 * (scripts/studio/build-sketch-sample.ts), because no consented real footage exists yet.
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
  /** The sketched film: when each drawing first appears, in seconds. */
  sketch?: { firstUse: Record<string, number>; builtWith: string };
}

/**
 * What each received file is, which shot it fills, and the drawing that stands in for it in the
 * sample film. The drawings are original; the stills under them are credited in BACKGROUNDS.
 */
export const RECEIVED: Array<{ file: string; shot: string; what: string; scene: string }> = [
  { file: "rafiqul-interview.mp4", shot: "Interview (waist up)", what: "The interview: seven questions, answered in his own words", scene: "interview" },
  { file: "pump-water-into-channel.mp4", shot: "People at work", what: "Water from the pump running into a field channel", scene: "channel" },
  { file: "pump-solar-panels.mp4", shot: "The equipment or installation", what: "The solar panels and the pump", scene: "panels" },
  { file: "paddy-fields-wide.mp4", shot: "Wide shot of the place", what: "The rice fields the pump waters", scene: "paddy" },
  { file: "technician-hands-detail.mp4", shot: "Close detail", what: "Hands at work on a pump motor", scene: "hands" },
  { file: "farmers-harvest.mp4", shot: "Surroundings", what: "A farmer carrying the harvest", scene: "harvest" },
];

/** The real places under the drawings: stills from openly licensed films, with no recognisable people. */
export const BACKGROUNDS: Array<{ used: string; source: string; url: string; author: string; licence: string; where: string }> = [
  { used: "Rice fields and the road", source: "Cinematic BANGLADESH in 4K - DJI Mini 2 - Part 1", url: "https://commons.wikimedia.org/wiki/File:Cinematic_BANGLADESH_in_4K_-_DJI_Mini_2_-_Part_1.webm", author: "Nishaan Ahmed", licence: "CC BY 3.0", where: "Bangladesh." },
  { used: "The tube well, trough, path and the pump close-up", source: "Video of a tube-well in Chugawan village, Moga, Punjab, India", url: "https://commons.wikimedia.org/wiki/File:Video_of_a_tube-well_in_Chugawan_village,_Moga_tehsil,_Moga_district,_Punjab,_India,_19_April_2023.webm", author: "MaplesyrupSushi", licence: "CC BY-SA 4.0", where: "India, standing in for Bangladesh." },
  { used: "The solar panels from above", source: "Agrivoltaics pilot plant at Heggelbach Farm in Germany 01", url: "https://commons.wikimedia.org/wiki/File:Agrivoltaics_pilot_plant_at_Heggelbach_Farm_in_Germany_01.webm", author: "Tobi Kellner", licence: "CC0", where: "Germany, standing in for Bangladesh." },
];

/** What the editor would deal with before approving this cut. */
export const REVIEW_NOTES: Array<{ at: number | null; words?: string; note: string; action: string }> = [
  { at: 29, words: "three months", note: "“Three months” of training is a figure the brief didn't include.", action: "Confirm it with the association before approval, or cut it." },
  { at: 3, note: "His name and role on screen come from the contributor's form.", action: "Check the spelling with him before approval." },
  { at: null, note: "Captions are made from the recording.", action: "Read them against the sound; fix any word in the caption editor." },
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

/** When a note names words, find them in the cut, so the time stays right when the film is re-cut. */
export function noteAt(s: SampleSnapshot, n: { at: number | null; words?: string }): number | null {
  if (!n.words) return n.at;
  const e = s.cut.excerpts.find((x) => x.text.includes(n.words!));
  if (!e) return n.at;
  return Math.floor(e.filmAt + (e.text.indexOf(n.words) / e.text.length) * e.lengthSec);
}
