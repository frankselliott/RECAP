import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { RuleBasedPlanner, type StoryContext } from "../src/editorial.js";
import { runFirstCut } from "../src/firstcut.js";
import { run } from "../src/proc.js";
import { LocalWhisperTranscriber, OpenAIWhisperTranscriber, type Transcript } from "../src/transcribe.js";
import { MEDIA, ROOT, neutralBrand } from "./fixture-plan.js";

/**
 * End-to-end first cut on SYNTHETIC material: a computer-voice interview
 * (espeak-ng reading a fictional script) over a test pattern, plus synthetic
 * B-roll. This proves the pipeline (checks → transcription → selection →
 * assembly → render). It is not an editorial or film-quality demonstration.
 */

const PY = join(ROOT, ".venv-asr/bin/python");
const SPEECH = join(MEDIA, "interview-speech.mp4");
const ready = existsSync(PY) && existsSync(SPEECH);
const d = ready ? describe : describe.skip;
const WORK = join(ROOT, "out/first-cut-tests");

const story: StoryContext = {
  storyId: "story-e2e-synthetic",
  associationId: "assoc-demo-a",
  title: "Keeping the production lines running",
  format: "member-story",
  whatIsHappening: "A (fictional) food processor installed rooftop solar to cope with power cuts.",
  audience: "Small manufacturers considering solar",
  desiredOutcome: "Members ask the association about financing support",
  language: "en",
};

d("local transcription (synthetic computer voice)", () => {
  let tr: Transcript;
  beforeAll(async () => {
    tr = await new LocalWhisperTranscriber({ python: PY, model: "base.en" }).transcribe(SPEECH, { language: "en" });
  });
  it("returns ordered word timings in source seconds", () => {
    expect(tr.words.length).toBeGreaterThan(80);
    for (let i = 1; i < tr.words.length; i++) expect(tr.words[i]!.start).toBeGreaterThanOrEqual(tr.words[i - 1]!.end);
    expect(tr.words.at(-1)!.end).toBeLessThanOrEqual(60);
  });
  it("recognises the script's key words", () => {
    const text = tr.words.map((w) => w.text.toLowerCase()).join(" ");
    for (const k of ["solar", "bank", "electricity", "association"]) expect(text).toContain(k);
  });
});

d("hosted transcription request shape (mocked network)", () => {
  it("sends whisper-1 a compact audio file and asks for word timestamps", async () => {
    let form: FormData | undefined;
    const fake = (async (_url: string, init: RequestInit) => {
      form = init.body as FormData;
      return new Response(JSON.stringify({ language: "english", duration: 2, words: [{ word: "Hello", start: 0, end: 0.4 }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const t = await new OpenAIWhisperTranscriber({ apiKey: "test-key", fetch: fake }).transcribe(SPEECH);
    expect(form!.get("model")).toBe("whisper-1");
    expect(form!.getAll("timestamp_granularities[]")).toContain("word");
    expect((form!.get("file") as Blob).size).toBeLessThan(25 * 1024 * 1024);
    expect(t.words[0]!.text).toBe("Hello");
  });
});

d("automatic first cut (synthetic material, rule-based selection)", () => {
  beforeAll(async () => {
    await rm(WORK, { recursive: true, force: true });
  });

  it("asks for an interview instead of cutting when only supporting footage exists", async () => {
    const r = await runFirstCut({
      story: { ...story, storyId: "story-e2e-no-interview" },
      brand: { ...neutralBrand, logoPath: "fixtures/media/logo.png" },
      uploads: [{ id: "br-wide", path: join(MEDIA, "broll-wide.mp4"), role: "supporting", description: "Wide view", illustrative: true }],
      mediaRoot: ROOT,
      workDir: WORK,
      transcriber: new LocalWhisperTranscriber({ python: PY, model: "base.en" }),
      planner: new RuleBasedPlanner(),
    });
    expect(r.status).toBe("needs-material");
    expect(r.needs[0]).toMatch(/interview is needed/);
    expect(r.renders).toHaveLength(0);
  });

  it("reports a damaged interview in plain language and does not cut", async () => {
    const r = await runFirstCut({
      story: { ...story, storyId: "story-e2e-damaged" },
      brand: { ...neutralBrand, logoPath: "fixtures/media/logo.png" },
      uploads: [{ id: "int-bad", path: join(MEDIA, "truncated.mp4"), role: "interview", speaker: { name: "Placeholder" } }],
      mediaRoot: ROOT,
      workDir: WORK,
      transcriber: new LocalWhisperTranscriber({ python: PY, model: "base.en" }),
      planner: new RuleBasedPlanner(),
    });
    expect(r.status).toBe("needs-material");
    expect(r.checks[0]!.usable).toBe(false);
    expect(r.needs[0]).toMatch(/could not be used/);
  });

  it("renders landscape and vertical cuts whose captions are words the speaker said", async () => {
    const r = await runFirstCut({
      story,
      brand: { ...neutralBrand, logoPath: "fixtures/media/logo.png" },
      uploads: [
        { id: "int-speech", path: SPEECH, role: "interview", speaker: { name: "Placeholder Speaker", role: "Fictional owner (computer voice)" }, illustrative: true },
        { id: "br-wide", path: join(MEDIA, "broll-wide.mp4"), role: "supporting", description: "Wide view of the site", illustrative: true },
        { id: "br-vertical", path: join(MEDIA, "broll-vertical.mov"), role: "supporting", description: "Phone clip of the roof", illustrative: true },
        { id: "br-detail", path: join(MEDIA, "broll-detail.mp4"), role: "supporting", description: "Detail of equipment", illustrative: true },
      ],
      mediaRoot: ROOT,
      workDir: WORK,
      transcriber: new LocalWhisperTranscriber({ python: PY, model: "base.en" }),
      planner: new RuleBasedPlanner(),
      disclosure: "Synthetic test · computer voice · not real footage",
    });
    expect(r.error).toBeUndefined();
    expect(r.status).toBe("rendered");
    expect(r.renders.map((x) => x.name)).toEqual(["landscape-16x9", "vertical-9x16"]);
    expect(r.planner?.planner).toBe("rule-based");
    expect(r.transcripts[0]!.provider).toBe("local-whisper");

    const edl = JSON.parse(await readFile(r.edlPath!, "utf8"));
    const transcript = JSON.parse(await readFile(join(WORK, story.storyId, "editorial-plan.json"), "utf8"));
    const spoken = transcript.excerpts.map((e: { transcript: string }) => e.transcript).join(" ");
    expect(edl.captions.length).toBeGreaterThan(3);
    for (const c of edl.captions) expect(spoken).toContain(c.text);
    expect(edl.tracks.video.some((v: { role: string }) => v.role === "b-roll")).toBe(true);
    expect(edl.graphics.some((g: { kind: string; primaryText: string }) => g.kind === "disclosure" && /Synthetic/.test(g.primaryText))).toBe(true);

    for (const out of r.renders) {
      const p = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", out.video]);
      expect(p.stdout.trim()).toBe(out.name.startsWith("landscape") ? "1920,1080" : "1080,1920");
      expect(Math.abs(out.durationSec - edl.durationSec)).toBeLessThan(0.1);
      expect(out.method).toBe("ffmpeg");
    }
  });
});
