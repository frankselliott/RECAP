# RECAP Story Studio

An **independent concept** by Elliott Franks showing one possible production approach for the
Renewable Energy Council Asia-Pacific (RECAP) communications pilot. It is **not** an officially
commissioned or endorsed RECAP product, and it uses a neutral demonstration brand.

The core experience: describe a story → receive a visual production brief → upload the requested
footage → automatically receive a privately branded first cut.

## Status

Work proceeds through the development gates in the brief. See [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md)
for the checklist, test evidence and what is blocked.

| Gate | State |
| --- | --- |
| 1. Prove a real film | Engine, transcription (local Whisper working; hosted adapters ready), editorial selection and the automatic first-cut job work end to end on **synthetic material** (computer voice, test patterns). A real editorial demonstration is blocked on consented footage; AI selection is waiting for Anthropic credentials (rule-based planner used meanwhile). |
| 2. Branded production | Deterministic FFmpeg branded output for two associations. Canva: versioned component registry, per-association variants, social cards per story version with preflight and post-export layout checks, review and package wiring. Checked live on the Canva Test account through the Canva connector and end to end in the app with Canva simulated; **Story Studio's own Canva connection not yet run against the real account** (needs the integration's client ID and secret). See [docs/CANVA.md](docs/CANVA.md). |
| 3. Contributor journey | Web app, private storage, secure links, resumable phone uploads, automatic checks and the automatic first cut work end to end locally (10 of 10 checks, synthetic material). Not yet deployed: needs a hosted Supabase project. |
| 4. Review and repeatability | Review page with timecoded notes, a fact check against the brief, three-stage approval (RECAP, association, featured organisation via its own link) and an automatic publication package. A second fictional association produced its own branded first cut with no code change (12 of 12 checks, synthetic material). |
| 5. Polish and demonstrate | Not started |

## Layout

```
packages/engine   Media engine: EDL schema + validation, material checks, normalisation cache,
                  documentary assembler, FFmpeg renderer, subtitle export, transcription
                  adapters, story formats, editorial selection (Claude or rule-based),
                  automatic first-cut job (src/firstcut.ts, CLI in src/cli.ts)
packages/studio   Shot library, brief generators, clip classification, readiness rules
apps/web          Next.js app: editor pages and the contributor assignment page (/c/<link>)
apps/worker       Job worker: automatic checks and first cuts
supabase/         Database schema, row-level security and storage policies
workers/asr       Local speech-to-text with word timings (faster-whisper, CPU)
scripts/          Fixture generation
docs/             Implementation checklist and findings
```

## Running the engine tests

Requires Node 22+ and FFmpeg/FFprobe 6+ built with libass, libx264 and libx265.

```bash
npm install
python3 -m venv .venv-asr && .venv-asr/bin/pip install -r workers/asr/requirements.txt   # local transcription
npm run fixtures          # generates SYNTHETIC placeholder clips into fixtures/media (gitignored); needs espeak-ng for the computer-voice interview
npm test                  # unit + media integration tests
npx tsx packages/engine/test/render-fixture.ts   # renders out/story-fixture-1/*.mp4 for inspection
```

## Running the web app locally

Needs Docker for local Supabase.

```bash
npx supabase start && npx supabase db reset      # schema + private storage bucket
# put the printed API URL, anon key and service role key into apps/web/.env.local:
#   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
npx tsx scripts/studio/seed.ts                   # illustrative demo data; prints sign-in and a contributor link
npm run build -w @studio/web && npm run start -w @studio/web
npm run worker                                   # in another terminal
npx tsx scripts/studio/e2e-contributor.ts        # end-to-end contributor journey check
npx tsx scripts/studio/e2e-review.ts             # review, approvals, package and a second association
```

## Configuration

| Variable | Purpose |
| --- | --- |
| `TRANSCRIPTION_PROVIDER` | `openai-whisper-1` (default when `OPENAI_API_KEY` is set; the demo choice), `local-whisper` (default otherwise) or `elevenlabs-scribe` |
| `WHISPER_PYTHON`, `WHISPER_MODEL` | Python interpreter with faster-whisper, model name (default `base`) |
| `OPENAI_API_KEY` / `ELEVENLABS_API_KEY` | Hosted transcription credentials |
| `ANTHROPIC_API_KEY`, or the Workload Identity Federation variables (`ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID`, `ANTHROPIC_IDENTITY_TOKEN_FILE`) | Enables Claude editorial selection; without them the rule-based planner is used |
| `PLANNER=rule-based` | Force the rule-based planner |
| `CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET` | Canva Connect integration (server-side only) |
| `CANVA_TOKEN_KEY` | 32 random bytes, base64: encrypts stored Canva tokens (server-side only) |
| `CANVA_REGISTRY_PATH` | Optional JSON file replacing the built-in Canva component registry |
