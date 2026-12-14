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
| 1. Prove a real film | Deterministic FFmpeg engine working and tested on **synthetic fixtures**. A real editorial demonstration is blocked on consented footage and transcription access. |
| 2. Branded production | Not started |
| 3. Contributor journey | Not started |
| 4. Review and repeatability | Not started |
| 5. Polish and demonstrate | Not started |

## Layout

```
packages/engine   Media engine: EDL schema + validation, material checks, normalisation cache,
                  documentary assembler, FFmpeg renderer, subtitle export
scripts/          Fixture generation
docs/             Implementation checklist and findings
```

## Running the engine tests

Requires Node 22+ and FFmpeg/FFprobe 6+ built with libass, libx264 and libx265.

```bash
npm install
npm run fixtures          # generates SYNTHETIC placeholder clips into fixtures/media (gitignored)
npm test                  # unit + media integration tests
npx tsx packages/engine/test/render-fixture.ts   # renders out/story-fixture-1/*.mp4 for inspection
```
