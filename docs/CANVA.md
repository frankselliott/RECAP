# Canva in Story Studio

Canva works behind the existing workflow. Contributors never see it. The FFmpeg first cut is
always made first and stays the master; Canva adds editable, association-branded social cards
for each story version. If Canva is not configured, not connected or fails, the story carries on
with the FFmpeg films and thumbnail, and the review page says why there are no cards.

Last updated 2026-12-14, registry version `2026-12-14.1`.

## How it works

1. **Brand profile.** Each association has a confirmed FFmpeg brand profile, and (for Canva) a
   variant of each Canva component recoloured to its palette and listed in the registry.
2. **Component registry** (`packages/engine/src/canva-registry.ts`, replaceable with a JSON file
   via `CANVA_REGISTRY_PATH`). Versioned. Lists every master as protected, each component's
   fields, text limits, page roles and layout guard zones, and each association's variants.
3. **After each first cut** the worker queues a `canva` job for that render
   (`apps/worker/src/canva-job.ts`).
4. **Content** comes only from approved material (`packages/engine/src/canva-content.ts`):
   the story title, the association's website and call to action, a whole line of dialogue from
   the approved cut (word for word, with the speaker's agreed name), a figure only if an editor
   entered it with its source and period, and a clean frame from a supporting shot in the cut.
   A card whose content is missing is left out with a reason. Every text field is always sent
   (blank when unused) so no template sample text survives.
5. **Preflight:** text over a layout's limit blocks that card. Quotes, figures, sources and names
   are never shortened or reworded to fit. A photo that would lose more than 40% to cropping is
   not used; smaller crops are flagged for the reviewer.
6. **Live check** of the variant's dataset against the registry before anything is uploaded.
7. **Generate:** upload the frame, autofill the association's variant with `create_from_design`
   (a NEW design; the variant is never changed), export the kept pages as PNG.
8. **Validate:** each exported page is checked for overflow (text inside zones that must stay
   plain background). Canva does not shrink long text; it lets it run into other elements.
9. **Record** a `canva_outputs` row tied to the story, render, component version and registry
   version, with status `unavailable`, `blocked`, `failed`, `failed-validation`,
   `needs-visual-review` or `ready`. Previews live in private storage.
10. **Regenerate only what changed:** an input hash covers everything that affects the cards;
    an unchanged hash reuses the previous output without a new Canva design.
11. **Review:** the review page shows the cards, problems, crops and left-out cards, the
    editable Canva link, and lets a RECAP editor name speakers, add a confirmed figure, remake,
    or confirm the cards. Only an output that passed the layout check can be confirmed, and only
    confirmed (`ready`) cards go in the publication package.

Never done: overwriting, editing or republishing a master or brand template (`update_design` is
never sent; the client refuses a protected id coming back as a result), publishing anything,
scraping Canva or using browser cookies, or calling an FFmpeg film a Canva export.

## Account and components (Canva Test account, Canva Pro)

Inspected through the Canva connector on 2026-12-14. Folder `FAHdroCME8I`.

| Component | Id | Use in Story Studio |
| --- | --- | --- |
| Social cards 4:5 (QA03: story, quote, impact, opportunity; `story_photo` + 12 text fields) | `DAHdrzGVgFg` | Master for the association variants. Protected. |
| Coastal Renewables Network variant (fictional) | `DAHdr5FgZrg` | Generated from for that association. #113D4B on #EAF5F5. Extra image fields `speaker_photo`, `project_photo`, `partner_photo`. |
| Regional Clean Power Alliance variant (fictional) | `DAHdr-atytE` | Same, #542C56 on #FBF1E8. |
| Brand template (12 text fields, no image field) | `EAHdrzic3Ic` | Registered for reference; not recoloured or republished. |
| Vertical video composition (QA06, `opening_video`) | `DAHdr3Alh20` | Testing only: carries fixed QA text and a placeholder second page. |
| V2 component libraries 16:9 / 9:16 (11 pages each) | `DAHdruEMxCY` / `DAHdrh8vKYA` | Reference for editors: no autofill fields. Page roles and limits are in the registry notes. |
| Social cards V2, brand demo, QA01, 02, 04, 05, 07 | `DAHdriOMMPg`, `DAHdro82di4`, … | Protected; not used automatically. |

The accent colours (#D6F269, #F0A549) are not used for text on the light panels: too little
contrast. Association branding is done with per-association variants because Canva Connect has no
REST endpoint for recolouring or editing elements (the variants were recoloured through the Canva
connector by Claude and should be checked by a person; see "Still to do").

## Acceptance tests and evidence

Evidence categories:
**(1)** previously verified through ChatGPT;
**(2)** independently verified through Claude Code (via the Canva connector, on the real Canva Test account);
**(3)** verified through the running Story Studio app (local stack, real worker, real pages);
**(4)** simulated (Story Studio against a local stand-in for Canva serving real exported pages, or unit tests);
**(5)** blocked or unsupported.

A ChatGPT test (1) does not show the Story Studio integration works. Nothing below in (2) was done
by Story Studio's own Canva Connect client: that needs the integration credentials (see setup).

| # | Test | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Connector reaches the Canva Test account; V2 designs, QA designs and folder are visible | Pass | 2 |
| 2 | Brand template `EAHdrzic3Ic` dataset has the 12 named text fields | Pass | 2 (also reported in 1) |
| 3 | QA03 has `story_photo` + 12 text fields; QA06 has `opening_video` (image type) | Pass | 2 |
| 4 | V2 component libraries have no autofill fields | Confirmed (dataset empty) | 2 |
| 5 | Per-association variants made as copies; masters unchanged afterwards (QA03 dataset re-read) | Pass | 2 |
| 6 | Same illustrative story autofilled into both variants as new designs (`DAHdr1ELo9g`, `DAHdry3GRZo`) | Pass | 2 |
| 7 | Blank text values are accepted and leave the box empty (no sample text) | Pass | 2 |
| 8 | Long headline and quote: Canva overflows into other elements (`DAHdryz0Q-U`) | Observed | 2 |
| 9 | Overflow detection on those real exports; clean exports of both brands pass | Pass | 4 (unit tests on the real PNGs) |
| 10 | Video autofill into `opening_video` with the FFmpeg vertical film (`DAHdryWoGBc`), MP4 export | Pass: audio kept, 0 ms offset (envelope correlation 0.98); QA text overlays the film | 2 |
| 11 | Video autofill straight after upload fails (`thumbnail_generation_error`); works ~45 s later | Observed; the worker retries | 2 |
| 12 | Registry consistency: every master and variant protected; page fields exist | Pass | 4 |
| 13 | Live dataset vs registry check | Pass (and fails when a field is missing) | 4 |
| 14 | Nothing invented: verbatim quote, named speaker, impact only with a confirmed figure, all 12 text fields sent | Pass | 3 (app) + 4 (Canva side) |
| 15 | Quote/figure never shortened; card left out with a reason; headline too long blocks | Pass | 4 |
| 16 | Crop: >40% loss refused; smaller crops flagged | Pass | 4 |
| 17 | Each association's own variant used, as `create_from_design`; `update_design` never sent | Pass | 3 + 4 |
| 18 | Outputs tied to story, render, component and registry version; previews private | Pass | 3 |
| 19 | Unchanged inputs not regenerated | Pass | 3 + 4 |
| 20 | Overflowing page caught after generation, status `failed-validation`, cannot be confirmed | Pass | 3 + 4 |
| 21 | Editor sees cards, confirms after a clean remake; settings page shows registry, no secrets | Pass | 3 |
| 22 | Canva not configured: recorded with a plain reason; FFmpeg films unaffected; existing journeys still pass | Pass | 3 |
| 23 | Package contains only confirmed cards plus the editable design link | Pass | 3 + 4 |
| 24 | OAuth connect (PKCE) and token refresh with Story Studio's own integration | Built; tested against the documented contract only | 4; real run **5 (blocked: no client id/secret)** |
| 25 | Story Studio's client uploading, autofilling and exporting on the real account | Not run | **5 (blocked: no client id/secret)** |
| 26 | Canva-made film replacing the FFmpeg film | Not used: no production video template with text fields yet | 5 |

Unit tests: `packages/engine/test/canva-content.test.ts`, `canva.test.ts` (fixtures are real
exports in `packages/engine/test/fixtures/canva`, made from synthetic, illustrative content).
App run: `scripts/studio/e2e-canva.ts` (9 checks).

## Setup (for the real account)

1. In the Canva Developer Portal (signed in to the Canva Test account, MFA on), create an
   integration. Scopes: `design:content:read`, `design:content:write`, `design:meta:read`,
   `brandtemplate:meta:read`, `brandtemplate:content:read`, `asset:read`, `asset:write`.
2. Add the redirect URL: `{APP_URL}/api/canva/callback` (for local use Canva expects
   `http://127.0.0.1:3000/api/canva/callback`; set `APP_URL` to match, or `CANVA_REDIRECT_URI`).
3. Server-side settings (never in the repository or the browser):
   `CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET`, `CANVA_TOKEN_KEY` (`openssl rand -base64 32`; encrypts
   stored tokens). Optional: `CANVA_REGISTRY_PATH`.
4. Sign in as a RECAP editor, open **Canva** in the header, press **Connect Canva**, approve.
5. Run the smoke test below.

## Repeatable smoke test

Through Story Studio (real account, after setup):

1. `npx tsx scripts/studio/e2e-contributor.ts` (or deliver any illustrative story by hand) so a
   first cut exists for each fictional association.
2. Open each story's review page. Social cards should read "Made: check them and confirm".
3. Open the Canva link: it must be a new design in the account, not the variant.
4. Check the previews against the rules: verbatim quote, named speaker, no impact card unless a
   figure was entered, no sample text, crops acceptable. Confirm.
5. Re-run Canva for the same render without changes: the output is reused (no new design).
6. Enter a confirmed figure: cards are remade with the impact card.
7. Record results in the table above with category 3.

Without credentials (simulated): `npx tsx scripts/studio/e2e-canva.ts` with the local stack and
`next start` running. Through the Canva connector (category 2): read the variant datasets,
autofill both variants with the same illustrative data, export PNG, run the guard-zone check on
the exports, and re-read the QA03 dataset to confirm the master is unchanged.

## Still to do

* Real run of Story Studio's own Canva Connect client (needs the client id and secret).
* A person to look at both variants in Canva and confirm the recolouring (record `confirmedBy`).
* A production video composition with its own text fields, then test 26.
* Speaker, project and partner photos are supported by the variants but only filled when an
  approved photo is supplied; no upload path for them yet.
