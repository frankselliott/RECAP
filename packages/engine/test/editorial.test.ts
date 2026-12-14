import { describe, expect, it } from "vitest";
import { assemble } from "../src/assemble.js";
import { FallbackPlanner, PlanningError, RuleBasedPlanner, planFromSelection, plannerBriefing, speechUnits, type PlanningInput, type Selection } from "../src/editorial.js";
import { FORMATS } from "../src/formats.js";
import { AnthropicPlanner } from "../src/planner-anthropic.js";
import type { Asset } from "../src/schema.js";
import { TranscriptionError, parseOpenAIVerbose, parseScribe, tidyWords, transcriberFromEnv, type Word } from "../src/transcribe.js";
import { validateEdl } from "../src/validate.js";
import { neutralBrand } from "./fixture-plan.js";

/** Build timed words from sentences: 0.3 s per word, 0.9 s pause between sentences. */
function wordsFrom(sentences: string[]): Word[] {
  const out: Word[] = [];
  let t = 0.5;
  for (const s of sentences) {
    for (const w of s.split(" ")) {
      out.push({ start: Math.round(t * 1000) / 1000, end: Math.round((t + 0.26) * 1000) / 1000, text: w });
      t += 0.3;
    }
    t += 0.9;
  }
  return out;
}

const SENTENCES = [
  "We run a small food processing business in the city.",
  "Power cuts were stopping our production lines every week.",
  "The bank asked for two years of electricity bills.",
  "Our association helped us find a certified installer quickly.",
  "Production rarely stops now even when the grid fails.",
  "Collect your bills before the first meeting with the bank.",
];
const words = wordsFrom(SENTENCES);
const interview: Asset = { id: "int-a", associationId: "assoc-demo-a", kind: "interview", path: "x/int.mp4", durationSec: 40, hasAudio: true, width: 1920, height: 1080, illustrative: true };
const broll: Asset = { id: "br-roof", associationId: "assoc-demo-a", kind: "broll", path: "x/roof.mp4", durationSec: 9, hasAudio: true, width: 1920, height: 1080, illustrative: true };
const vertical: Asset = { id: "br-bills", associationId: "assoc-demo-a", kind: "broll", path: "x/bills.mov", durationSec: 6, hasAudio: false, width: 1080, height: 1920, illustrative: true };

const input: PlanningInput = {
  story: {
    storyId: "story-unit",
    associationId: "assoc-demo-a",
    title: "Keeping the lines running",
    format: "member-story",
    whatIsHappening: "A food processor installed rooftop solar to cope with power cuts.",
    audience: "Small manufacturers considering solar",
    desiredOutcome: "Members ask the association about financing support",
  },
  brand: neutralBrand,
  output: { width: 1920, height: 1080, fps: 25, maxDurationSec: 120 },
  interviews: [{ asset: interview, speaker: { name: "Placeholder Speaker", role: "Owner" }, transcript: { provider: "test", model: "t", language: "en", words } }],
  supporting: [
    { asset: broll, description: "Wide shot of the factory roof with panels" },
    { asset: vertical, description: "Close-up of electricity bills on a desk" },
  ],
  disclosure: "Synthetic unit-test data",
};

const goodSelection: Selection = {
  centralQuestion: "How did solar keep production going?",
  angle: "A practical owner's account.",
  excerpts: [
    { fromUnit: "int-a--u1", toUnit: "int-a--u2", purpose: "opening", why: "situation" },
    { fromUnit: "int-a--u3", toUnit: "int-a--u4", purpose: "challenge", why: "finance" },
    { fromUnit: "int-a--u6", toUnit: "int-a--u6", purpose: "practical-advice", why: "advice" },
  ],
  broll: [
    { assetId: "br-bills", excerptIndex: 1, startSec: 0, purpose: "Bills while finance is described" },
    { assetId: "br-roof", excerptIndex: 2, startSec: 50, purpose: "Roof while advice is given" },
  ],
  coldOpenAssetId: "br-roof",
  endCard: { title: "Thinking about solar finance?", subtitle: "Ask your association." },
  editorNotes: ["Check the installer is certified."],
};

describe("speech units", () => {
  it("splits on sentence ends and keeps exact word timings", () => {
    const u = speechUnits("int-a", words);
    expect(u).toHaveLength(SENTENCES.length);
    expect(u[0]!.text).toBe(SENTENCES[0]);
    expect(u[0]!.id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(u[1]!.start).toBe(words[10]!.start);
  });
  it("splits on long pauses without punctuation", () => {
    const w: Word[] = [
      { start: 0, end: 0.3, text: "yes" },
      { start: 0.35, end: 0.6, text: "we" },
      { start: 2.0, end: 2.3, text: "then" },
    ];
    expect(speechUnits("a", w).map((x) => x.text)).toEqual(["yes we", "then"]);
  });
});

describe("selection → plan (no invented words, no invented timecodes)", () => {
  it("uses the speaker's exact words and cuts on word boundaries without touching neighbours", () => {
    const r = planFromSelection(input, goodSelection, { planner: "test", editorNotes: [] });
    expect(r.issues).toEqual([]);
    const [e1, e2] = r.plan.excerpts;
    expect(e1!.transcript).toBe(`${SENTENCES[0]} ${SENTENCES[1]}`);
    expect(e2!.transcript).toBe(`${SENTENCES[2]} ${SENTENCES[3]}`);
    const u = speechUnits("int-a", words);
    expect(e1!.sourceIn).toBeLessThanOrEqual(u[0]!.start);
    expect(e1!.sourceOut).toBeGreaterThanOrEqual(u[1]!.end);
    expect(e1!.sourceOut).toBeLessThan(u[2]!.start);
    expect(e2!.sourceIn).toBeGreaterThan(u[1]!.end);
  });
  it("clamps footage start inside the clip and fits vertical phone clips", () => {
    const r = planFromSelection(input, goodSelection, { planner: "test", editorNotes: [] });
    const roof = r.plan.broll!.find((b) => b.assetId === "br-roof")!;
    expect(roof.sourceOut).toBeLessThanOrEqual(broll.durationSec);
    expect(r.plan.broll!.find((b) => b.assetId === "br-bills")!.framing).toBe("fit");
  });
  it("drops invented unit ids, repeated words, unknown footage and backwards ranges, and says so", () => {
    const bad: Selection = {
      ...goodSelection,
      excerpts: [
        { fromUnit: "int-a--u1", toUnit: "int-a--u1", purpose: "opening", why: "" },
        { fromUnit: "int-a--u99", toUnit: "int-a--u99", purpose: "evidence", why: "invented" },
        { fromUnit: "int-a--u1", toUnit: "int-a--u2", purpose: "context", why: "repeat" },
        { fromUnit: "int-a--u5", toUnit: "int-a--u4", purpose: "outcome", why: "backwards" },
      ],
      broll: [{ assetId: "br-drone", excerptIndex: 0, startSec: 0, purpose: "not supplied" }, { assetId: "br-roof", excerptIndex: 1, startSec: 0, purpose: "points at dropped excerpt" }],
    };
    const r = planFromSelection(input, bad, { planner: "test", editorNotes: [] });
    expect(r.plan.excerpts).toHaveLength(1);
    expect(r.plan.broll).toHaveLength(0);
    expect(r.issues.length).toBe(5);
  });
  it("refuses to produce a plan with no usable excerpts", () => {
    expect(() => planFromSelection(input, { ...goodSelection, excerpts: [{ fromUnit: "zz", toUnit: "zz", purpose: "opening", why: "" }] }, { planner: "t", editorNotes: [] })).toThrow(PlanningError);
  });
  it("assembles into a valid EDL whose captions are the speaker's words", () => {
    const r = planFromSelection(input, goodSelection, { planner: "test", editorNotes: [] });
    const assets = r.plan.assets as Asset[];
    const v = validateEdl(assemble({ ...r.plan, assets }));
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const spoken = words.map((w) => w.text).join(" ");
    for (const c of v.edl.captions) expect(spoken).toContain(c.text);
    expect(v.edl.graphics.some((g) => g.kind === "disclosure")).toBe(true);
  });
});

describe("rule-based planner (no AI)", () => {
  it("makes a valid draft and labels itself as non-AI", async () => {
    const r = await new RuleBasedPlanner().plan(input);
    expect(r.provenance.planner).toBe("rule-based");
    expect(r.provenance.editorNotes.join(" ")).toMatch(/without AI/);
    expect(validateEdl(assemble(r.plan)).ok).toBe(true);
  });
  it("uses the interview with usable speech even when a silent clip is listed first", async () => {
    const silent: Asset = { ...interview, id: "int-silent", path: "x/silent.mp4", durationSec: 10 };
    const r = await new RuleBasedPlanner().plan({ ...input, interviews: [{ asset: silent, speaker: { name: "Placeholder" }, transcript: { provider: "test", model: "t", language: "en", words: [] } }, ...input.interviews] });
    expect(r.plan.excerpts.every((a) => a.assetId === "int-a")).toBe(true);
  });
});

describe("fallback when the AI planner fails", () => {
  const failing = { name: "claude", plan: async () => { throw new Error("529 overloaded_error"); } };
  it("makes the rule-based draft and tells the editor why", async () => {
    const logs: string[] = [];
    const r = await new FallbackPlanner(failing, new RuleBasedPlanner(), (m) => logs.push(m)).plan(input);
    expect(r.provenance.planner).toBe("rule-based");
    expect(r.provenance.editorNotes[0]).toMatch(/AI selection was unavailable \(529 overloaded_error\)/);
    expect(logs).toHaveLength(1);
    expect(validateEdl(assemble(r.plan)).ok).toBe(true);
  });
  it("uses the AI planner when it works", async () => {
    const ok = { name: "claude", plan: (i: PlanningInput) => new RuleBasedPlanner().plan(i).then((r) => ({ ...r, provenance: { ...r.provenance, planner: "claude" } })) };
    expect((await new FallbackPlanner(ok).plan(input)).provenance.planner).toBe("claude");
  });
  it("still reports missing material instead of hiding it", async () => {
    await expect(new FallbackPlanner(failing).plan({ ...input, interviews: [] })).rejects.toBeInstanceOf(PlanningError);
  });
});

describe("Anthropic planner (stubbed client, no network)", () => {
  const stub = (resp: object) => {
    const calls: any[] = [];
    const client = { beta: { messages: { parse: async (p: any) => (calls.push(p), resp) } } };
    return { client: client as any, calls };
  };
  it("sends the briefing with structured output, fallbacks and the default model, then validates the answer", async () => {
    const { client, calls } = stub({ stop_reason: "end_turn", model: "claude-opus-5-5", parsed_output: goodSelection });
    const r = await new AnthropicPlanner({ client }).plan(input);
    expect(calls[0].model).toBe("claude-opus-5-5");
    expect(calls[0].fallbacks).toBe("default");
    expect(calls[0].output_config.format.type).toBe("json_schema");
    expect(calls[0].messages[0].content).toContain("[int-a--u3]");
    expect(calls[0].messages[0].content).toContain("br-bills");
    expect(r.provenance).toMatchObject({ planner: "anthropic", model: "claude-opus-5-5" });
    expect(r.plan.excerpts).toHaveLength(3);
  });
  it("turns a refusal into a plain-language planning error", async () => {
    const { client } = stub({ stop_reason: "refusal", model: "claude-opus-5-5", parsed_output: null });
    await expect(new AnthropicPlanner({ client }).plan(input)).rejects.toThrow(/editor should make the selection/);
  });
  it("briefing carries the format's guidance and labels association facts as unverified", () => {
    const b = plannerBriefing({ ...input, story: { ...input.story, knownFacts: "Saved 30% on diesel" } });
    expect(b).toContain(FORMATS["member-story"].centralQuestionPrompt);
    expect(b).toMatch(/not yet verified/);
  });
});

describe("transcription adapters", () => {
  it("parses OpenAI verbose_json words and maps language names to ISO codes", () => {
    const t = parseOpenAIVerbose({ language: "english", duration: 3, words: [{ word: " Hello", start: 0.1, end: 0.4 }, { word: "there.", start: 0.4, end: 0.8 }] }, "whisper-1");
    expect(t).toMatchObject({ language: "en", model: "whisper-1" });
    expect(t.words.map((w) => w.text)).toEqual(["Hello", "there."]);
  });
  it("rejects a transcript with no word timings (e.g. text-only models)", () => {
    expect(() => parseOpenAIVerbose({ text: "Hello there" }, "gpt-transcribe")).toThrow(TranscriptionError);
  });
  it("parses ElevenLabs Scribe words, skipping spacing and audio events", () => {
    const t = parseScribe(
      {
        language_code: "ben",
        words: [
          { text: "আমরা", type: "word", start: 0.1, end: 0.5, speaker_id: "speaker_0", logprob: -0.1 },
          { text: " ", type: "spacing", start: 0.5, end: 0.6, logprob: 0 },
          { text: "(laughs)", type: "audio_event", start: 0.6, end: 1.0, logprob: 0 },
          { text: "সৌর", type: "word", start: 1.0, end: 1.4, speaker_id: "speaker_0", logprob: -0.2 },
        ],
      },
      "scribe_v2",
    );
    expect(t.language).toBe("bn");
    expect(t.words.map((w) => w.text)).toEqual(["আমরা", "সৌর"]);
    expect(t.words[0]!.speaker).toBe("speaker_0");
  });
  it("tidies overlapping and empty words", () => {
    const w = tidyWords([
      { start: 1, end: 1.5, text: "b" },
      { start: 0, end: 1.2, text: "a" },
      { start: 1.5, end: 1.6, text: "  " },
    ]);
    expect(w.map((x) => x.text)).toEqual(["a", "b"]);
    expect(w[1]!.start).toBeGreaterThanOrEqual(w[0]!.end);
  });
  it("selects the provider from configuration and rejects unknown ones", () => {
    expect(transcriberFromEnv({}).name).toBe("local-whisper");
    expect(transcriberFromEnv({ OPENAI_API_KEY: "sk-test" }).name).toBe("openai-whisper-1");
    expect(transcriberFromEnv({ OPENAI_API_KEY: "sk-test", TRANSCRIPTION_PROVIDER: "local-whisper" }).name).toBe("local-whisper");
    expect(transcriberFromEnv({ TRANSCRIPTION_PROVIDER: "elevenlabs-scribe" }).name).toBe("elevenlabs-scribe");
    expect(() => transcriberFromEnv({ TRANSCRIPTION_PROVIDER: "gpt-transcribe" })).toThrow(/Unknown/);
  });
});
