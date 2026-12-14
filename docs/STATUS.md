# Status: what works, what is blocked, untested and deferred

As of 14 December 2026, branch `claude/project-thread-sgl2kl` (PR #2). Evidence for each gate is in [IMPLEMENTATION.md](IMPLEMENTATION.md), Canva in [CANVA.md](CANVA.md), deployment in [DEPLOYMENT.md](DEPLOYMENT.md), demo in [DEMO.md](DEMO.md).

All material used so far is **synthetic**: a computer voice reading a fictional script, over test patterns. Everything below proves the pipeline, not film quality.

## Working (tested locally)

| Area | Evidence |
| --- | --- |
| Engine: EDL schema and validation, checks, normalisation, documentary assembly, FFmpeg render 16:9 + 9:16, captions, loudness −16 LUFS | Engine unit and media tests (`npm test`) |
| Transcription with word timings (local Whisper) | Tests and every e2e run |
| Rule-based editorial selection; quotes can't be invented or reworded | Unit tests |
| Commissioning → brief → shot cards → contributor link | e2e-contributor 10/10 |
| Phone uploads: resumable, re-signed after expiry, checked automatically | e2e-contributor |
| Tenant isolation, private storage, scoped expiring links | e2e-contributor, e2e-review |
| Fact check against the brief, timecoded notes, three-stage approval, featured organisation via its own link | e2e-review 12/12 |
| Publication package: films, subtitles, story sheet, approval record, written story, social drafts (verbatim, no added figures) | e2e-review |
| Focused revisions (word fix, speaker name, remove or reorder excerpts, trim, end card) without new uploads | e2e-revise 4/4 |
| Canva social cards against a local fake of the Canva API, and live through the Canva connector (category 2) | e2e-canva 9/9; CANVA.md |
| Stories screen: CSV export, monthly report, budget, time and outcome tracking | Studio unit tests; manual check |
| Provider failures: transcription outage gives a clear message and "Try again"; AI planner outage falls back to the rule-based draft with a note | e2e-failures 3/3, real providers with invalid keys |
| Leadership demo at `/demo`: no account, static files only, simulated phone assignment that uploads nothing | e2e-demo 3/3 |
| Accessibility: axe (WCAG 2.1 A/AA and best practice) on 11 pages at 1280 px and 360 px with no violations and no sideways scrolling | `scripts/studio/a11y.cjs`, after fixes in this gate |
| Worker container (Debian 13, FFmpeg 7.1, brand fonts, optional local Whisper) made a real first cut | DEPLOYMENT.md |
| Hosted profile: new Supabase key names, 50 MB cap refused in browser and on server before upload | Run against the local stack with the hosted settings |

## Blocked (waiting on someone or something outside the code)

| Item | Waiting on |
| --- | --- |
| A real, consented story for the demo and for judging film quality | An association and a contributor |
| Claude editorial selection and Claude briefs in real use | `ANTHROPIC_API_KEY`, or a Workload Identity Federation decision, which ties to the hosting choice |
| OpenAI Whisper transcription in real use | `OPENAI_API_KEY` |
| Story Studio's own Canva connection (category 3 tests) | Elliott: client secret, `.env.local`, OAuth connect on his computer |
| Hosted Supabase: link, migrations, editor grant, hosted smoke test | Elliott runs the commands in DEPLOYMENT.md (database password and keys stay with him) |
| Phone interview uploads on hosted Supabase | Pro plan with a ≥ 5 GB file limit (Free allows 50 MB per file) |

## Untested

- Anything against the **hosted** Supabase project (the new publishable and secret keys, storage limits, Auth email settings).
- The Claude planner and brief generator against the real API with a valid key. Stub and invalid-key paths are tested.
- OpenAI and ElevenLabs transcription with valid keys. Request shape and error paths are tested.
- Story Studio's own Canva OAuth, token refresh, autofill and export (category 3).
- Bangla (Bengali) captions in a real render. Fonts are now in the worker image, but no render has been made.
- Real phones on real mobile networks. Uploads were tested by throttling and cutting connections in a browser, and layouts at phone sizes.
- Screen readers. Automated axe checks only.
- The featured-organisation review page (`/r/…`) has functional e2e coverage but wasn't in the axe run.
- Load: more than one worker, or several stories rendering at once.

## Deferred (not built on purpose)

- Google Drive as a crew footage drop or package delivery (Elliott: maybe later).
- Web app hosting provider: not chosen yet.
- Out of scope in the brief: native apps, social scheduling, automated publishing, full CRM, video conferencing, AI avatars, synthetic documentaries, a general video editor, complex analytics and billing.

## Limitations and risks

- **Film quality is unproven.** Until real footage runs through it, nobody knows how well the automatic first cut serves an editor. That is the main risk to the pilot.
- **Transcription mistakes reach quotes.** Local Whisper heard "collect" as "correct" and "Placeholder" as "PlaySolder". Editors must listen before approving. The review page, story sheet and Canva confirmation all say so, and focused revisions fix it in minutes. The hosted model may differ.
- **Cost exposure.** Processing only starts from contributor links that an editor created, and the public demo can't start anything. Spend limits still belong on the OpenAI and Anthropic accounts.
- **Free Supabase plan.** 50 MB per file, the project pauses after a week of inactivity, and there are no backups.
- **Single region (ap-southeast-1).** Uploads from distant members will be slower. Resumable uploads cope, but slowly.
- **Canva text overflow.** Canva does not shrink long text. Story Studio limits text before autofill and checks guard zones after export, but each new template needs its limits measured.
- **Not an official RECAP product.** Demo associations are fictional. No RECAP or partner branding has been used or invented.
