# Canva Connect integration findings

Checked against the official Canva developer documentation on 2026-12-14:

* Autofill guide: https://www.canva.dev/docs/apps/rest-apis/autofill-guide/
* Create design autofill job: https://www.canva.dev/docs/apps/rest-apis/reference/autofills/create-design-autofill-job/
* Create design export job: https://www.canva.dev/docs/apps/rest-apis/reference/exports/create-design-export-job/
* Create asset upload job: https://www.canva.dev/docs/apps/rest-apis/reference/assets/create-asset-upload-job/
* Authentication: https://www.canva.dev/docs/apps/rest-apis/authentication/

These are Canva's **Connect REST APIs** (`https://api.canva.com/rest/v1`), called from Story
Studio's server. They are separate from the Canva Apps SDK (apps that run inside the Canva
editor), Canva's MCP tools and consumer features. Contributors never touch Canva.

## What the documentation says

| Topic | Finding |
| --- | --- |
| Authentication | OAuth 2.0 authorization code with PKCE (`S256`). Token endpoint `POST /oauth/token`, client authenticated with HTTP Basic. Refresh tokens are single use: every refresh returns a new one, which must be saved. Service apps can use client credentials instead (charged against a team API credit pool). |
| Plan eligibility | Autofill on behalf of a user needs Canva Pro (incl. Education and Nonprofits), Teams or Enterprise. The account needs multi-factor authentication. Canva says usage limits will be introduced later. |
| Scopes | `design:content:read`, `design:content:write`, `design:meta:read`, `brandtemplate:meta:read`, `brandtemplate:content:read`, `asset:read`, `asset:write` |
| Template data | `GET /brand-templates/{id}/dataset` lists fillable fields: `text`, `image`, `chart`. A **video** is supplied in an image field as `{"type":"video","asset_id":...}`. Media fields only accept uploaded assets. |
| Asset upload | `POST /asset-uploads`, binary body, `Content-Type: application/octet-stream`, `Asset-Upload-Metadata: {"name_base64": ...}` (name up to 50 characters). Asynchronous job; failures `file_too_big`, `import_failed`, `fetch_failed`. 30 requests/minute per user. |
| Autofill | `POST /autofills` with `brand_template_id` and `data`; poll `GET /autofills/{job}`. Result gives the design's edit URL and thumbnail. 60 requests/minute per user. |
| Export | `POST /exports` with `{"design_id", "format": {"type":"mp4","quality":"horizontal_1080p"}}` (also 480p/720p/4k and `vertical_*`; the orientation name does not crop or rotate). Job status `in_progress` / `success` / `failed`; failure codes include `license_required`, `approval_required`, `internal_failure`. Download URLs expire after 24 hours. |

## What Story Studio implements (`packages/engine/src/canva.ts`, `src/branded.ts`)

* PKCE authorisation URL, code exchange, client credentials, automatic refresh with the
  single-use refresh token persisted through a `TokenStore`.
* Brand template dataset retrieval, and a check of the association's field mapping against the
  live dataset before any upload (wrong field names and wrong field types are reported in plain
  language).
* Asset upload, autofill and export jobs with polling, bounded retries on 429/5xx (honouring
  `Retry-After`), timeouts, and Canva's own failure reason surfaced.
* Export download without sending our bearer token to the pre-signed URL.
* Branded production step: the FFmpeg render is always made first and is the master. Canva is
  used for the film only when the association has a video template **that a person has tested
  and confirmed** (`videoTemplateVerifiedBy`), Canva is connected, and the exported MP4 passes
  inspection (has the interview audio, is not shorter than the edit, adds no more than a few
  seconds). Otherwise the FFmpeg film is used and the reason is recorded. The disclosure line
  states which method produced the film; a local render is never labelled as a Canva export.
* Thumbnail: Canva image template when configured, otherwise a deterministic FFmpeg branded
  thumbnail (clean source frame, primary-colour band, heading font, logo).

## What has been tested

| Feature | Status |
| --- | --- |
| Our client against the **documented** request/response contract | Tested against an in-process fake of the API (`test/canva-fake.ts`): PKCE, refresh, dataset, upload, autofill, export, 429 retry, failed export job, mapping check |
| Acceptance of a Canva export only after inspecting timing and audio | Tested with the fake returning (a) our own film and (b) a truncated, silent file |
| Deterministic FFmpeg branded fallback for two different associations | Tested on real renders: end-card colour sampled from the video frame, fonts, caption and lower-third treatment per brand, manifest brand version, branded thumbnail colour |
| **Real Canva account, template, upload, autofill, MP4 export, inspection of the exported film** | **Not tested: no Canva credentials or eligible account yet.** Nothing in this repository claims it works against real Canva. |
| Whether a Canva video template can carry a 45–90 s film without changing timing or audio | Unknown until a real template is tested. This is why a person must confirm a template before it is used. |

## To complete the real test

1. A Canva Pro, Teams or Enterprise account with MFA, and an integration created in the Canva
   Developer Portal with the scopes above and a redirect URL.
2. `CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET` set as server-side secrets.
3. A brand template with one image field for the film and text fields for title and call to
   action, plus (optionally) an image template for the thumbnail.
4. Run the branded step for one story, open the design link, export, and inspect the MP4
   (duration, cropping, audio continuity, captions, branding, editability). Record results here.
