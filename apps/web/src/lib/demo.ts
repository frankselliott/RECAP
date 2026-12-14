import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Brief } from "@studio/core";

/**
 * The leadership demo reads ONLY static files exported by scripts/studio/build-demo.ts into
 * public/demo/. It never touches the database, private storage or the worker, so a stranger
 * with the link cannot reach private footage or start any processing.
 */
export const DEMO_SLUG = "solar-food-line";
export const demoFile = (name: string) => `/demo/${DEMO_SLUG}/${name}`;

export interface DemoStory {
  kind: "completed-example";
  label: string;
  builtAt: string;
  builtWith: string;
  title: string;
  association: { name: string; website: string | null };
  format: string;
  captureMethod: string;
  brief: Brief & { generator: string };
  shots: { key: string; shotType: string; status: "essential" | "helpful" | "optional"; whatToFilm: string; supplied: boolean }[];
  footage: { name: string; role: string; still: string; durationSec: number | null; resolution: string | null; sizeBytes: number | null; checks: string; findings: { message: string }[]; speaker: string | null; fulfils: string[] }[];
  versions: { version: number; method: string; durationSec: number | null; planner: string | null; changes: string[] }[];
  verification: { kind: string; message: string; quote: string; at_sec: number | null; brief_statement: string | null; resolution: string | null }[];
  approvals: { stage: string; decision: string; by: string; at: string }[];
  files: Record<"film16x9" | "film9x16" | "poster" | "subtitles" | "storySheet" | "writtenStory" | "socialCopy" | "approvalRecord", string>;
  packageContents: string[];
}

// `next build apps/web` from the repository root runs with the root as cwd, so look in both places.
const dir = () => [join(process.cwd(), "public"), join(process.cwd(), "apps", "web", "public")].map((p) => join(p, "demo", DEMO_SLUG)).find((d) => existsSync(d)) ?? join(process.cwd(), "public", "demo", DEMO_SLUG);

export async function loadDemo(): Promise<DemoStory | null> {
  try {
    return JSON.parse(await readFile(join(dir(), "demo.json"), "utf8")) as DemoStory;
  } catch {
    return null;
  }
}

export async function loadDemoText(name: string): Promise<string> {
  if (!/^[a-z0-9-]+\.(md|json|srt)$/.test(name)) throw new Error("not a demo file");
  return readFile(join(dir(), name), "utf8");
}

export const fmtSec = (s: number | null | undefined) => (s == null ? "–" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
export const STAGE_LABEL: Record<string, string> = { editorial: "RECAP editorial", association: "Association reviewer", "featured-org": "Featured organisation" };
