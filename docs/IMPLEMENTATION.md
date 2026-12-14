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
| Transcription with word timestamps, swappable adapter | ✅ (local) / 🟡 (hosted) | `src/transcribe.ts`. `TRANSCRIPTION_PROVIDER` = `local-whisper` (faster-whisper on the worker, `workers/asr`), `openai-whisper-1` or `elevenlabs-scribe`. Local adapter tested on a computer-voice recording (word timings ordered, key words recognised). Hosted adapters tested against mocked responses and a mocked request (form fields, upload size) only: no provider keys yet. Text-only models such as `gpt-transcribe` are rejected because they return no timings. Provider choice is still open with Elliott. |
| Editorial selection that cannot invent quotes or timecodes | ✅ | `src/editorial.ts`. Planners pick ranges of numbered speech units; the system maps them to word-boundary source ranges with breath handles that never run into neighbouring words, and uses the speaker's verbatim words. Invented unit ids, repeated words, backwards ranges and unsupplied footage are dropped and reported. 16 unit tests |
| AI editorial selection with Claude | 🟡 | `src/planner-anthropic.ts`: `claude-opus-5-5`, structured output constrained to `SelectionSchema`, server-side refusal fallback, refusal and truncation turned into plain-language errors. Tested with a stubbed client only: **no Anthropic credentials yet** (API key or Workload Identity Federation both work with no code change) |
| Rule-based planner (no AI) | ✅ | Deterministic draft used when no AI credentials are configured; labels itself "made without AI" in the editor notes |
| Story formats | ✅ | `src/formats.ts`: Member story and Deal barrier fully specified (structure, accuracy risks, target length); policy explainer, market opportunity and association achievement configured but disabled |
| Automatic first cut job | ✅ (synthetic) | `src/firstcut.ts`, `src/cli.ts`: checks → normalise → transcribe → sufficiency check → select → assemble → validate → render 16:9 and 9:16. Asks for material in plain language instead of cutting when there is no usable interview or too little speech. End-to-end test renders both outputs from a computer-voice interview and checks every caption is a word the speaker said |

## Gate 2: Prove branded production

| Item | State | Evidence / notes |
| --- | --- | --- |
| Canva Connect adapter (OAuth PKCE + refresh, client credentials, template dataset, asset upload, autofill, MP4/PNG export, download) | 🟡 | `src/canva.ts`. Verified against the official docs (findings in [CANVA.md](CANVA.md)); 7 tests against a fake of the documented API. **Not run against real Canva: no credentials or eligible account.** |
| Field-mapping check against the live template before uploading | ✅ (fake) | Wrong names and wrong field types reported in plain language |
| Canva export accepted only after inspection (audio present, not shorter than the edit, limited extra length); untested templates refused | ✅ (fake) | `src/branded.ts`; tested with a good export, a truncated silent export, a failed export job, and an unconfirmed template |
| Deterministic FFmpeg branded fallback | ✅ | Same edit rendered for two fictional associations with different colours, fonts, caption style, lower-third treatment and logo. End-card colour sampled from the rendered frames; brand version in the manifest |
| Branded thumbnail | ✅ (FFmpeg) / 🟡 (Canva) | `src/thumbnail.ts`: clean source frame (no burned captions), primary-colour band, heading font, logo |
| Production method disclosed | ✅ | Disclosure line and `branded-outputs.json` say FFmpeg or Canva and why Canva was not used; a local render is never labelled as a Canva export |

## Gate 3: Prove the contributor journey

Run locally against Supabase (Postgres, Auth, private Storage) started with the Supabase CLI, the
Next.js app (`apps/web`, production build) and the worker (`apps/worker`). Material is synthetic.

| Item | State | Evidence / notes |
| --- | --- | --- |
| Commissioning: story request → brief with questions, shot cards and reasons | ✅ (template) / 🟡 (Claude) | `packages/studio/src/brief.ts`, `brief-anthropic.ts`. Template generator tested; the Claude generator is built but waiting for credentials. Commissioner text is passed as data, never as instructions |
| Visual shot cards (original diagrams, framing, sound, tips, alternatives) | ✅ | `packages/studio/src/shots.ts`; phone screenshot in project files |
| Tenant isolation, private media, server-side authorisation | ✅ | Row-level security on every table (`supabase/migrations`); private `media` bucket; e2e proves an unsigned public URL does not serve a render |
| Scoped, expiring, revocable contributor links | ✅ | Only a SHA-256 of the 32-byte secret is stored; e2e: revoked, expired and malformed links refused; one story's link cannot touch another story's media |
| Mobile uploads, resumable (TUS, 6 MB chunks), re-signed after expiry | ✅ | e2e: upload cut at 12 MB of 37 MB, server offset confirmed, finishing early refused (409), resumed from 12 MB with a fresh signature, stored bytes match by SHA-256 |
| Bulk delivery with suggested classification | ✅ | Unlabelled clips are linked to the best-matching shot as a recorded suggestion. An e2e run caught a silent "close-up" clip being suggested as an interview; fixed (close-ups are interviews only when speech is detected) |
| Automatic checks | ✅ | `check-media` jobs in the worker; results shown to the contributor in plain language |
| "I've finished": consent, missing-shot feedback, one first cut per set of material | ✅ | e2e: missing essential shot named and nothing started; no consent refused; second press does not start a second job (deduplicated in the database) |
| Automatic first cut from uploaded material | ✅ | e2e: worker produced landscape and vertical films, subtitles and thumbnail, stored privately and recorded against the story (story → first-cut-ready) |
| Durable job queue with retries | ✅ | `claim_job` (skip-locked, lock expiry); processing failures retry with backoff, then mark the story failed; waiting on checks does not count as an attempt |

Run it: `scripts/studio/seed.ts` (demo editor, two illustrative associations, a story and a link)
and `scripts/studio/e2e-contributor.ts` (10 checks). Both refuse to run against a non-local Supabase.

### Bugs found and fixed during Gate 3

* The rule-based planner used whichever interview came first, so a silent clip could block the cut. It now uses the interview with the most usable speech (unit test added).
* A processing failure was recorded as a finished job. It now goes back to the queue for retry.
* Local transcription now finds the repository's `.venv-asr` automatically.

### Latest Gate 3 run (2026-12-14)

```
scripts/studio/e2e-contributor.ts: 10 passed, 0 failed
packages/studio: 13 passed; packages/engine editorial: 17 passed
```

## Gate 4: Prove editorial review and repeatability

Run locally (Supabase, production build of `apps/web`, worker). Material is synthetic; associations are fictional.

| Item | State | Evidence / notes |
| --- | --- | --- |
| Review page: play the film, timecoded notes, request changes or approve | ✅ | `apps/web/src/app/(editor)/stories/[id]/review`; driven through the real page with Playwright |
| Fact check against the brief | ✅ | `packages/engine/src/consistency.ts`: figures that contradict the brief, and figures in the cut that the brief does not support, become items a RECAP editor must confirm (with a written note) before approval. Deterministic, conservative, no AI |
| Approvals in order: RECAP editorial → association → featured organisation | ✅ | Rules in `packages/studio/src/review.ts` (unit tested). Only a reviewer from the story's own association can give the association approval; the featured organisation approves through an expiring link for one film version, with no account |
| Publication package | ✅ | Built by the worker after the final approval: both films, subtitles, thumbnail, `story.md` (summary, verbatim quotes with a "check against the film" warning, credits) and `approval-record.json` (approvals, fact checks, consent). Never published automatically |
| Second association, second first cut, no code change | ✅ | Different fictional association, format (deal barrier), computer-voice speaker and brand. Brand checked from rendered pixels |
| Missing essential shot | ✅ | Submission names the missing shot and starts nothing |
| Optional shot never supplied | ✅ | The deal-barrier document shot was never uploaded; the first cut still ran |
| Contradicting interview | ✅ | Brief says 9 months, speaker says six: flagged, editorial approval refused until confirmed. No false alarm on the other story |
| Tenant isolation in review | ✅ | The other association's reviewer gets a 404 on the story |
| Transcription provider | ✅ | Demo default is OpenAI whisper-1 when `OPENAI_API_KEY` is set (Elliott's choice); local Whisper otherwise. Untested against OpenAI here: no key yet |

### Bugs found and fixed during Gate 4

* Landscape and vertical films had the same file name, so one overwrote the other in storage. Stored files are now named by role, and the e2e test checks each stored film's frame size.
* The test harness blocked Node's event loop while the worker ran, so reused HTTP connections failed. The worker now runs asynchronously in tests.

### Latest Gate 4 run (2026-12-14)

```
scripts/studio/e2e-review.ts: 12 passed, 0 failed
scripts/studio/e2e-contributor.ts: 10 passed, 0 failed
npm test: packages/engine 74 passed; packages/studio 18 passed
```

### Sources read (2026-12-14)

* recap.asia: read. RECAP describes itself as the peak industry forum for renewable energy in the Asia-Pacific, initiated by the Smart Energy Council and launched at COP29 (2024), with headquarters planned for Indonesia.
* Director of Communications and Marketing listing (LinkedIn): read. It confirms the pilot to April 2027, the weekly story cycle, white-labelled output in each association's voice kept separate from RECAP's own brand, production spend tracking, story-level outcome reporting, approval by featured organisations before publication, and that Canva and Claude are among the expected tools.
* Communications Project Officer listing (LinkedIn): **not readable** from the build environment (LinkedIn serves a sign-in wall). The verified requirements in the brief are used for this role.

### Bugs found and fixed during Gate 1

* faster-whisper's bundled PyAV decoder failed with the installed PyAV version (`metadata_errors` argument). The ASR worker now decodes audio with the system FFmpeg instead.
* FFmpeg 6.1 `amix` stopped the whole mix at 3 s when layers began with `adelay`, and `adelay`
  was not applied reliably in a long chain. Audio layers are now built as
  `[silence][clip][silence]` with `concat`, each exactly the film's length, mixed over a silent bed.
  The media test asserts there is no unplanned silence inside any dialogue segment.

### Latest test run

```
packages/engine: vitest run (2026-12-14)
 Test Files  6 passed (6)
      Tests  66 passed (66)
```

## Canva integration supplement

Folded into the existing build (no restart): see [CANVA.md](CANVA.md) for the flow, the registry,
the acceptance table with evidence categories, setup and the smoke test.

* Engine: `canva-registry.ts` (versioned registry, protected masters, guard zones measured on real
  exports), `canva-content.ts` (content from approved material only, preflight, crop check, input
  hash, overflow check on exported PNGs), `canva.ts` (`create_from_design`, design dataset, page
  exports, protected-id guard).
* Database: `20261214020000_canva_outputs.sql` (`canva_outputs`, sealed `canva_connections`,
  OAuth state, association website and call to action, `stories.confirmed_impact`).
* Worker: `canva` job after each first cut; package includes only confirmed cards.
* Web: Canva settings page (status, connect, registry), OAuth routes, review-page cards with
  speaker names, confirmed figure, remake and confirm.
* Demo associations renamed to the supplement's fictional brands (Coastal Renewables Network,
  Regional Clean Power Alliance) with example.org websites.
* Tests: engine 88, studio 20; e2e-canva 9/9 (Canva simulated), e2e-contributor 10/10, e2e-review 12/12.

## Gate 5: Polish and demonstrate

Summary of what works, what is blocked, untested and deferred: [STATUS.md](STATUS.md). Demo: [DEMO.md](DEMO.md). Deployment: [DEPLOYMENT.md](DEPLOYMENT.md).

| Item | State | Evidence / notes |
| --- | --- | --- |
| Completed story leadership can explore without waiting or signing in | ✅ (synthetic) | `/demo`, static files built by `scripts/studio/build-demo.ts` with the real pipeline; e2e-demo 3/3. A real consented story is still needed for an outstanding example |
| "Experience the workflow" clearly separated from completed examples and live processing | ✅ | Real contributor screen in a simulated mode: files never leave the device (e2e-demo checks no request is sent) |
| Public demo can't expose private footage or incur processing cost | ✅ | Demo pages read only `public/demo`; no database, storage, worker or Canva calls |
| Focused revisions | ✅ | `packages/engine/src/revise.ts`, `apps/worker/src/revise-job.ts`; e2e-revise 4/4 |
| Written story and social drafts in the package (verbatim, no added figures) | ✅ | `packages/studio/src/writeups.ts`; e2e-review |
| CSV export, monthly report, budget/time/outcome tracking | ✅ | `packages/studio/src/export.ts` (formula-injection safe); `20261214040000_tracking.sql` |
| Provider failure and recovery | ✅ | AI planner outage → rule-based draft with a note; transcription outage → clear message and "Try again"; e2e-failures 3/3 with real providers and invalid keys; no credential in any message |
| Accessibility | ✅ (automated) | axe WCAG 2.1 A/AA + best practice on 11 pages at 1280 px and 360 px: 0 violations after fixes (labels on file inputs, heading order, landmarks, contrast, phone overflow). Screen reader testing not done |
| Inspect rendered films | ✅ | Demo films: −16.2 LUFS, 48 kHz, captions match the words; fixed one-word caption orphans |
| Deployment | 🟡 | Worker container made a real first cut (Debian 13, FFmpeg 7.1; Debian 12's FFmpeg 5.1 fails). Hosted Supabase profile, new key names, 50 MB Free-plan cap enforced before upload. Not deployed: hosted steps run from Elliott's computer |
| Remove unnecessary functionality | ✅ | Reviewed: nothing removed. The ElevenLabs adapter and disabled formats stay because the brief asks for replaceable adapters and configurable formats; neither appears in the UI |

### Bugs found and fixed during Gate 5

* The first cut's end card repeated the story title instead of the association's confirmed call to action.
* A renamed speaker changed the film but not the credits or written drafts.
* Repeated editor grants could add duplicate RECAP-wide memberships (nulls escape the unique constraint); a partial unique index now prevents it.
* A one-word caption tail could flash up on its own for half a second.
* The written story put a comma after the speaker's closing punctuation; attribution now comes before the quote, so the speaker's words are untouched.
* Building the web app from the repository root left the demo pages empty (the static export was looked up relative to the wrong folder).
