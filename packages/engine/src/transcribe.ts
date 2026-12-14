import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import { FFMPEG, runOk } from "./proc.js";

/**
 * Transcription adapters. Every provider returns the same `Transcript` shape:
 * words with start/end times in SOURCE seconds, which the editorial planner
 * needs to cut on word boundaries and keep captions on the words they show.
 *
 * Providers are swappable through `TRANSCRIPTION_PROVIDER`:
 *   - "local-whisper"     faster-whisper on the worker (no key, no data leaves the worker)
 *   - "openai-whisper-1"  OpenAI whisper-1 with word timestamps (retires 26 Feb 2027)
 *   - "elevenlabs-scribe" ElevenLabs Scribe with word timestamps
 * Text-only providers (e.g. gpt-transcribe, which returns no timings) are not
 * accepted here: a transcript without word timings cannot drive an accurate cut.
 */

export const WordSchema = z
  .object({
    start: z.number().nonnegative(),
    end: z.number().nonnegative(),
    text: z.string().min(1),
    confidence: z.number().min(0).max(1).optional(),
    speaker: z.string().optional(),
  })
  .strict();
export type Word = z.infer<typeof WordSchema>;

export const TranscriptSchema = z
  .object({
    provider: z.string(),
    model: z.string(),
    language: z.string(),
    durationSec: z.number().nonnegative().optional(),
    words: z.array(WordSchema),
  })
  .strict();
export type Transcript = z.infer<typeof TranscriptSchema>;

export interface TranscribeOptions {
  /** ISO language hint, e.g. "en", "bn", "id". Omit to auto-detect. */
  language?: string;
  timeoutMs?: number;
}

export interface Transcriber {
  readonly name: string;
  transcribe(mediaPath: string, opts?: TranscribeOptions): Promise<Transcript>;
}

export class TranscriptionError extends Error {}

type FetchLike = typeof fetch;

/** Clean, ordered, non-overlapping words. Providers occasionally emit zero-length or out-of-order words. */
export function tidyWords(words: Word[]): Word[] {
  const out: Word[] = [];
  for (const w of [...words].sort((a, b) => a.start - b.start)) {
    const text = w.text.trim();
    if (!text) continue;
    const prev = out[out.length - 1];
    const start = prev ? Math.max(w.start, prev.end) : w.start;
    const end = Math.max(start + 0.01, w.end);
    out.push({ ...w, text, start: round3(start), end: round3(end) });
  }
  return out;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Extract a compact mono speech track for upload to hosted providers (keeps uploads small). */
export async function extractSpeechAudio(mediaPath: string, outDir = tmpdir()): Promise<string> {
  await mkdir(outDir, { recursive: true });
  const out = join(outDir, `speech-${createHash("sha1").update(resolve(mediaPath)).digest("hex").slice(0, 12)}.m4a`);
  await runOk(FFMPEG, ["-nostdin", "-y", "-v", "error", "-i", mediaPath, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "aac", "-b:a", "48k", out], {
    timeoutMs: 10 * 60_000,
  });
  return out;
}

// ---------------------------------------------------------------- local whisper

/** The repo-local virtualenv (see workers/asr) when present, else the system python. */
function defaultWhisperPython(): string {
  const venv = resolve(import.meta.dirname, "../../../.venv-asr/bin/python");
  return existsSync(venv) ? venv : "python3";
}

export class LocalWhisperTranscriber implements Transcriber {
  readonly name = "local-whisper";
  constructor(
    private readonly cfg: { python?: string; script?: string; model?: string } = {},
  ) {}

  async transcribe(mediaPath: string, opts: TranscribeOptions = {}): Promise<Transcript> {
    const python = this.cfg.python ?? process.env.WHISPER_PYTHON ?? defaultWhisperPython();
    const script = this.cfg.script ?? process.env.WHISPER_SCRIPT ?? resolve(import.meta.dirname, "../../../workers/asr/transcribe_local.py");
    const model = this.cfg.model ?? process.env.WHISPER_MODEL ?? "base";
    const args = [script, mediaPath, "--model", model];
    if (opts.language) args.push("--language", opts.language);
    const r = await runOk(python, args, { timeoutMs: opts.timeoutMs ?? 30 * 60_000, maxOutputBytes: 32 * 1024 * 1024 });
    let raw: unknown;
    try {
      raw = JSON.parse(r.stdout);
    } catch {
      throw new TranscriptionError("Local transcription returned unreadable output.");
    }
    const parsed = z
      .object({
        language: z.string(),
        durationSec: z.number().optional(),
        model: z.string(),
        words: z.array(WordSchema),
      })
      .passthrough()
      .parse(raw);
    return { provider: this.name, model: parsed.model, language: parsed.language, durationSec: parsed.durationSec, words: tidyWords(parsed.words) };
  }
}

// ---------------------------------------------------------------- OpenAI whisper-1

const OpenAIVerboseSchema = z
  .object({
    language: z.string().optional(),
    duration: z.number().optional(),
    words: z.array(z.object({ word: z.string(), start: z.number(), end: z.number() }).passthrough()).optional(),
    segments: z.array(z.object({ start: z.number(), end: z.number(), text: z.string() }).passthrough()).optional(),
  })
  .passthrough();

const ISO_FROM_NAME: Record<string, string> = { english: "en", bengali: "bn", indonesian: "id", vietnamese: "vi", spanish: "es", french: "fr", portuguese: "pt", tagalog: "tl", thai: "th", hindi: "hi", swahili: "sw" };

export function parseOpenAIVerbose(raw: unknown, model: string): Transcript {
  const r = OpenAIVerboseSchema.parse(raw);
  if (!r.words?.length) {
    throw new TranscriptionError(`${model} returned no word timings; a timed transcript is required to cut accurately.`);
  }
  const lang = (r.language ?? "und").toLowerCase();
  return {
    provider: "openai",
    model,
    language: ISO_FROM_NAME[lang] ?? lang,
    durationSec: r.duration,
    words: tidyWords(punctuateFromSegments(r.words.map((w) => ({ start: w.start, end: w.end, text: w.word })), r.segments ?? [])),
  };
}

const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * whisper-1 returns word timings without punctuation, but its segment text is punctuated.
 * Carry each segment's punctuation and capitals onto the timed words, matching in order,
 * so excerpts can be cut on whole sentences. Words that don't line up are left as they are.
 */
export function punctuateFromSegments(words: Array<{ start: number; end: number; text: string }>, segments: Array<{ start: number; end: number; text: string }>) {
  if (!segments.length) return words;
  const tokens = segments.flatMap((s) => s.text.trim().split(/\s+/).filter(Boolean));
  const out = words.map((w) => ({ ...w }));
  let j = 0;
  for (const w of out) {
    const target = bare(w.text);
    if (!target) continue;
    // Look a few tokens ahead so one mismatch doesn't throw the rest out of step.
    for (let k = j; k < Math.min(tokens.length, j + 4); k++) {
      if (bare(tokens[k]!) === target) {
        w.text = tokens[k]!;
        j = k + 1;
        break;
      }
    }
  }
  return out;
}

export class OpenAIWhisperTranscriber implements Transcriber {
  readonly name = "openai-whisper-1";
  constructor(
    private readonly cfg: { apiKey?: string; fetch?: FetchLike; baseUrl?: string } = {},
  ) {}

  async transcribe(mediaPath: string, opts: TranscribeOptions = {}): Promise<Transcript> {
    const apiKey = this.cfg.apiKey ?? process.env.OPENAI_API_KEY;
    if (!apiKey) throw new TranscriptionError("OPENAI_API_KEY is not set.");
    const audio = await extractSpeechAudio(mediaPath);
    try {
      const form = new FormData();
      form.set("file", new Blob([await readFile(audio)], { type: "audio/mp4" }), "speech.m4a");
      form.set("model", "whisper-1");
      form.set("response_format", "verbose_json");
      form.append("timestamp_granularities[]", "word");
      form.append("timestamp_granularities[]", "segment");
      if (opts.language) form.set("language", opts.language);
      // A punctuated prompt nudges whisper-1 to keep punctuation in its segment text (English only,
      // so it never pulls another language towards English).
      if (!opts.language || opts.language === "en") form.set("prompt", "Hello, and welcome. This is an interview; please keep the punctuation.");
      const res = await (this.cfg.fetch ?? fetch)(`${this.cfg.baseUrl ?? "https://api.openai.com"}/v1/audio/transcriptions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10 * 60_000),
      });
      if (!res.ok) throw new TranscriptionError(`OpenAI transcription failed (${res.status}).`);
      return parseOpenAIVerbose(await res.json(), "whisper-1");
    } finally {
      await rm(audio, { force: true });
    }
  }
}

// ---------------------------------------------------------------- ElevenLabs Scribe

const ScribeSchema = z
  .object({
    language_code: z.string().optional(),
    words: z.array(
      z
        .object({
          text: z.string(),
          type: z.string(),
          start: z.number().nullable().optional(),
          end: z.number().nullable().optional(),
          speaker_id: z.string().nullable().optional(),
          logprob: z.number().optional(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

const ISO3_TO_1: Record<string, string> = { eng: "en", ben: "bn", ind: "id", vie: "vi", spa: "es", fra: "fr", por: "pt", tgl: "tl", tha: "th", hin: "hi", swa: "sw" };

export function parseScribe(raw: unknown, model: string): Transcript {
  const r = ScribeSchema.parse(raw);
  const words = r.words
    .filter((w) => w.type === "word" && w.start != null && w.end != null)
    .map((w) => ({
      start: w.start!,
      end: w.end!,
      text: w.text,
      confidence: w.logprob != null ? Math.min(1, Math.max(0, Math.exp(w.logprob))) : undefined,
      speaker: w.speaker_id ?? undefined,
    }))
    .map((w) => Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined)) as Word);
  if (!words.length) throw new TranscriptionError("Scribe returned no timed words.");
  const lang = (r.language_code ?? "und").toLowerCase();
  return { provider: "elevenlabs", model, language: ISO3_TO_1[lang] ?? lang, words: tidyWords(words) };
}

export class ElevenLabsScribeTranscriber implements Transcriber {
  readonly name = "elevenlabs-scribe";
  constructor(
    private readonly cfg: { apiKey?: string; model?: string; fetch?: FetchLike; baseUrl?: string } = {},
  ) {}

  async transcribe(mediaPath: string, opts: TranscribeOptions = {}): Promise<Transcript> {
    const apiKey = this.cfg.apiKey ?? process.env.ELEVENLABS_API_KEY;
    if (!apiKey) throw new TranscriptionError("ELEVENLABS_API_KEY is not set.");
    const model = this.cfg.model ?? process.env.SCRIBE_MODEL ?? "scribe_v2";
    const audio = await extractSpeechAudio(mediaPath);
    try {
      const form = new FormData();
      form.set("file", new Blob([await readFile(audio)], { type: "audio/mp4" }), "speech.m4a");
      form.set("model_id", model);
      form.set("timestamps_granularity", "word");
      form.set("diarize", "true");
      if (opts.language) form.set("language_code", opts.language);
      const res = await (this.cfg.fetch ?? fetch)(`${this.cfg.baseUrl ?? "https://api.elevenlabs.io"}/v1/speech-to-text`, {
        method: "POST",
        headers: { "xi-api-key": apiKey },
        body: form,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10 * 60_000),
      });
      if (!res.ok) throw new TranscriptionError(`Scribe transcription failed (${res.status}).`);
      return parseScribe(await res.json(), model);
    } finally {
      await rm(audio, { force: true });
    }
  }
}

// ---------------------------------------------------------------- selection + cache

/**
 * Provider choice. Demo default (Elliott, 2026-12-14): OpenAI whisper-1 when an OpenAI key is
 * configured, otherwise local Whisper. TRANSCRIPTION_PROVIDER always wins, so changing provider
 * later is configuration only.
 */
export function transcriberFromEnv(env: NodeJS.ProcessEnv = process.env): Transcriber {
  const p = env.TRANSCRIPTION_PROVIDER ?? (env.OPENAI_API_KEY ? "openai-whisper-1" : "local-whisper");
  switch (p) {
    case "local-whisper":
      return new LocalWhisperTranscriber();
    case "openai-whisper-1":
      return new OpenAIWhisperTranscriber();
    case "elevenlabs-scribe":
      return new ElevenLabsScribeTranscriber();
    default:
      throw new TranscriptionError(`Unknown TRANSCRIPTION_PROVIDER "${p}".`);
  }
}

async function fileHash(path: string): Promise<string> {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(path)) h.update(chunk as Buffer);
  return h.digest("hex");
}

/** Transcribe once per (file content, provider, language); re-runs read the cached JSON. */
export async function transcribeCached(t: Transcriber, mediaPath: string, cacheDir: string, opts: TranscribeOptions = {}): Promise<Transcript> {
  await mkdir(cacheDir, { recursive: true });
  const key = `${(await fileHash(mediaPath)).slice(0, 24)}-${t.name}-${opts.language ?? "auto"}.json`;
  const p = join(cacheDir, key);
  try {
    return TranscriptSchema.parse(JSON.parse(await readFile(p, "utf8")));
  } catch {
    const tr = await t.transcribe(mediaPath, opts);
    await writeFile(p, JSON.stringify(tr));
    return tr;
  }
}
