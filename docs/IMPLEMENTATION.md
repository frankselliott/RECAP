# Implementation checklist and evidence

Legend: ✅ done and tested · 🟡 partly done · ⛔ blocked · ⬜ not started

## Gate 1: Prove a real film

| Item | State | Evidence / notes |
| --- | --- | --- |
| Strict EDL schema (zod, `.strict()` everywhere, safe ids) | ✅ | `packages/engine/src/schema.ts`; tests reject unknown keys and path-like ids |
| Semantic validation: out-of-range timecodes, missing assets, picture gaps/overlaps, overlapping dialogue, B-roll outside the words it supports, captions off their source words, cross-association assets/brands | ✅ | `src/validate.ts`; 9 tests in `test/unit.test.ts` |
| Documentary assembler (speaker seen first, lower-third on first appearance, B-roll over the words it illustrates, return to speaker, short natural pauses, quiet natural sound, brand end card, disclosure for illustrative material) | ✅ | `src/assemble.ts`; 7 assembler tests |
| One interview reused across several excerpts; story completes with no optional footage | ✅ | assembler tests |
| Deterministic FFmpeg renderer (argument arrays, no shell, hard timeouts, media-root confinement, frame-aligned cuts, fill/fit framing with soft background for vertical clips, continuous interview audio, loudness normalised to −16 LUFS, burned captions and lower-thirds via libass) | ✅ | `src/render.ts`; renders 16:9 and 9:16 in tests, duration within one frame of EDL, no unplanned silence inside any dialogue segment, 48 kHz audio |
| Subtitle (SRT) export and render manifest recording production method ("ffmpeg", never presented as Canva), EDL hash, brand version, source ranges | ✅ | `src/ass.ts`, render manifest tests |
| Caption text injection hardening (ASS override braces/backslashes neutralised) | ✅ | unit test |
| Material checks: unreadable/damaged files (failure + recovery advice), no audio in an interview, quiet speech, clipping, mostly silent, mostly dark, low resolution. Plain-language advice, no scores | ✅ | `src/checks.ts`; 4 media tests incl. HEVC MOV phone clip |
| Normalisation to cached mezzanine (CFR, rotation applied, H.264, 48 kHz) keyed by content hash; originals untouched | ✅ | `src/normalize.ts`; cache test |
| Bangla script fallback font selection | 🟡 | font switching tested in ASS output; Noto Sans Bengali must be installed in the worker image (TTF) before a Bangla render is proven |
| **Real editorial demonstration with consented footage** | ⛔ | No consented footage supplied yet. All renders so far use synthetic fixtures (`scripts/make-fixtures.sh`): test patterns and tones, clearly labelled on screen. They prove the deterministic pipeline only, **not** film quality. |
| Transcription with word timestamps | ⛔ | Provider not yet chosen (Anthropic, the chosen AI provider, has no speech-to-text). Network access to providers is blocked in the current development session. |
| AI editorial selection (excerpts + B-roll mapping as a validated plan) | ⬜ | Will use Anthropic with strict output schemas; needs `ANTHROPIC_API_KEY` and network access |

### Bugs found and fixed during Gate 1

* FFmpeg 6.1 `amix` stopped the whole mix at 3 s when layers began with `adelay`, and `adelay`
  was not applied reliably in a long chain. Audio layers are now built as
  `[silence][clip][silence]` with `concat`, each exactly the film's length, mixed over a silent bed.
  The media test asserts there is no unplanned silence inside any dialogue segment.

### Latest test run

```
packages/engine: vitest run
 Test Files  2 passed (2)
      Tests  30 passed (30)
```
