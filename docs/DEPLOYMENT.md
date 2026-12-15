# Deployment

Story Studio has three parts:

- **Supabase** (hosted): Postgres, Auth and private Storage.
- **The web app** (`apps/web`, Next.js): any Node 22 host.
- **The worker** (`apps/worker`): a long-running container with FFmpeg.

Nothing is deployed yet. The hosted Supabase project exists: `ckicrwphoxeohlowmqxd`, ap-southeast-1, Free plan.

## Secrets

| Where it is used | Variable | Secret? |
| --- | --- | --- |
| Web and worker | `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_URL` | no |
| Web (sent to browsers for uploads) | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`) | no |
| Web server and worker only | `SUPABASE_SECRET_KEY` (`sb_secret_…`) | **yes** |
| Worker | `OPENAI_API_KEY` (transcription), `ANTHROPIC_API_KEY` or the Workload Identity Federation variables (editorial selection) | **yes** |
| Web server and worker | `CANVA_CLIENT_ID` (not secret), `CANVA_CLIENT_SECRET`, `CANVA_TOKEN_KEY` | **yes** (except the ID) |
| Web | `APP_URL`, `MAX_UPLOAD_BYTES`, `CONTRIBUTOR_LINK_TTL_DAYS` | no |
| Worker (email notifications, optional) | `RESEND_API_KEY` | **yes** |
| Worker (email notifications, optional) | `NOTIFY_FROM` (a sender on a domain verified in Resend), `APP_URL` (for links in the email) | no |

The legacy key names (`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) still work as fallbacks. Supabase plans to retire legacy keys in late 2026 or early 2027, so use the new keys.

Keep secrets in the host's secret store or in a gitignored `.env.*.local` file. Never put them in `NEXT_PUBLIC_*` variables, the repository, logs or tickets.

## Hosted Supabase: first-time setup (run on your own computer)

These commands use macOS `pbpaste`. Run them from the repository root.

```bash
git pull && npm install
cp .env.hosted.example .env.hosted.local

# Dashboard > Settings > API Keys. Copy the publishable key, then:
printf 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\n' "$(pbpaste)" >> .env.hosted.local
# Reveal and copy the secret key, then (this writes it without showing it, then clears the clipboard):
printf 'SUPABASE_SECRET_KEY=%s\n' "$(pbpaste)" >> .env.hosted.local; printf '' | pbcopy

npx supabase login
npx supabase link --project-ref ckicrwphoxeohlowmqxd     # asks for the database password
npx supabase db push --remote                                 # every migration in supabase/migrations, incl. the private 'media' bucket
npm run grant-editor:hosted -- d9b4141b-3d5c-4665-a175-7d1ef2457143
npm run hosted -- check                                  # bucket private, nothing readable without signing in, editors listed
```

The editor grant does not create a user. It adds the row that `actorFor()` reads: a `memberships` row with `association_id` null and the role `recap_editor`.

### Diagnosing the hosted project (read-only)

```bash
npm run hosted -- jobs [story-id]    # were uploads checked? "none was ever claimed" means no worker is polling this project
npm run hosted -- duplicates         # stories that look like repeats (same association, due date and title words); deletes nothing
```

After pulling new migrations, run `npx supabase db push --remote` before redeploying the web app. The critique round added `20261214070000_ux_fixes.sql`, `20261214080000_heartbeat_notifications.sql` and `20261214090000_two_approvals.sql`.

### Smoke test against the hosted project

```bash
npm run hosted -- demo-story d9b4141b-3d5c-4665-a175-7d1ef2457143   # one fictional association + story; prints a contributor link
npm run build:hosted && npm run start:hosted                        # app on http://127.0.0.1:3000 (use 127.0.0.1, not localhost)
npm run worker:hosted                                               # second terminal; needs FFmpeg 6+ locally, or use the container below
```

1. Sign in at `http://127.0.0.1:3000/sign-in` with the hosted user, and open Stories and the story.
2. Open the printed contributor link and upload a clip smaller than 50 MB.
3. Try a clip larger than 50 MB. It should be refused before any upload starts.

## Free plan limits

- **Upload size.** On the Free plan, Supabase rejects any single file over 50 MB. The hosted profile sets `MAX_UPLOAD_BYTES=52428800`, so the contributor page and the server refuse larger files before the upload starts.
  - Phone interview video is often larger than 50 MB. Before real use, upgrade to Pro and raise Storage > Settings > global file size limit to at least 5 GB.
  - Then raise `MAX_UPLOAD_BYTES` to match. Never set it above the project limit.
- **Pausing.** Free projects pause after a week of inactivity. Restore the project from the dashboard before a demo.

## Auth settings once the app is deployed

The app signs editors in with email and password only. It has no Supabase auth callback route, and email sign-ups stay disabled.

Even so, set Authentication > URL Configuration > **Site URL** to the deployed address. Add `https://<deployed-address>/**` to **Redirect URLs**, so that password-reset or invite emails, if used later, don't point to localhost.

The Canva callback `https://<deployed-address>/api/canva/callback` is registered in the Canva integration, not in Supabase. Add it there alongside the local one.

## Worker container

```bash
docker build -f apps/worker/Dockerfile -t story-studio-worker .
# optional on-worker transcription, no OpenAI key needed (bigger image, slower):
docker build -f apps/worker/Dockerfile --build-arg WITH_LOCAL_ASR=true -t story-studio-worker:asr .
docker run --env-file .env.hosted.local -e OPENAI_API_KEY story-studio-worker
```

- **Image contents.** Debian 13: FFmpeg 7.1 with libass, plus the fonts the brand profiles name (Inter, DejaVu, Caladea, Carlito, and Noto, including Bengali). Node 22, a non-root user, and `/work` as a disposable cache.
- **Tested.** Made a real first cut inside the container against the local stack: landscape 1920×1080, AAC 48 kHz, −16.2 LUFS, captions and brand fonts correct.
- **FFmpeg 5.1 fails.** Debian 12 ships FFmpeg 5.1, which fails the audio graph, so don't use a Debian 12 base image.
- **One worker is enough.** Jobs are claimed with row locks, so more workers can be added safely. CPU is the limit: a 3-minute story takes a few minutes on 2 vCPUs.
- **Resources.** Give it at least 2 vCPU, 4 GB RAM and 20 GB of disk.
- **Behind a TLS-intercepting proxy.** Pass the proxy's public CA certificate as a build argument: `--build-arg EXTRA_CA_CERT_B64=$(base64 -w0 <ca.crt>)`. It's a plain argument, not a secret mount, because Railway's Dockerfile builder doesn't support secret mounts. Never pass a private key or a token this way. Railway and Vercel don't need it.

## Web app on Vercel

- **Build.** `npm run build -w @studio/web` uses `next build --webpack`. Turbopack can't resolve the workspace packages' `.js`-suffixed imports.
- **Import.** In Vercel: Add New > Project > import `frankselliott/RECAP`.
  - Root Directory: `apps/web`. Keep "Include files outside the root directory in the Build Step" on (the default), because the app imports `packages/engine` and `packages/studio`.
  - Framework preset: Next.js. Build command: `next build --webpack`. Install command and output: leave the defaults.
  - Node.js version (Settings > Build and Deployment): 22.x.
- **Environment variables** (Production and Preview):

  | Name | Value | Sensitive |
  |---|---|---|
  | `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` | no |
  | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key | no (it's public by design) |
  | `SUPABASE_SECRET_KEY` | Supabase secret key | **yes** |
  | `APP_URL` | the Vercel production address, no trailing slash | no |
  | `MAX_UPLOAD_BYTES` | `52428800` on the Free plan | no |
  | `ANTHROPIC_API_KEY` | optional, for AI briefs | **yes** |
  | `CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET`, `CANVA_TOKEN_KEY`, `CANVA_REDIRECT_URI` | later, once the Canva callback is registered | secret and token key **yes** |

- **Uploads don't pass through Vercel.** Contributor files go straight to Supabase Storage on signed upload URLs, so Vercel's 4.5 MB request body limit doesn't apply.
- **After the first deploy.** Set `APP_URL` to the real address and redeploy. Then do the Auth settings above and the Canva callback.
- **The leadership demo** is static: `/demo` is served from `public/demo` and needs no database.

## Worker on Railway

The worker is a long-running poller, so it needs an always-on container, not a serverless function. It uses the image in `apps/worker/Dockerfile` unchanged.

1. New Project > Deploy from GitHub repo > `frankselliott/RECAP`.
2. Service > Variables, add `RAILWAY_DOCKERFILE_PATH=apps/worker/Dockerfile`. Railway then builds that Dockerfile from the repo root. Config-as-code files are deprecated on Railway, so the repo doesn't ship one.
3. Variables, all of them sealed except the URL and the provider name:

   | Name | Value |
   |---|---|
   | `SUPABASE_URL` | `https://<ref>.supabase.co` |
   | `SUPABASE_SECRET_KEY` | Supabase secret key |
   | `OPENAI_API_KEY` | for transcription (the image defaults to `TRANSCRIPTION_PROVIDER=openai-whisper-1`) |
   | `ANTHROPIC_API_KEY` | optional. Without it the rule-based editor makes the cut, and the review page says so |
   | Canva variables | later, same names as on Vercel |
   | `RESEND_API_KEY`, `NOTIFY_FROM`, `APP_URL` | optional. With them, editors get an email when a first cut is ready or something needs attention, and association reviewers when it's their turn to sign off. Without them the notices only appear on the "This week" page |

   No OpenAI key yet? Add `WITH_LOCAL_ASR=true` and `TRANSCRIPTION_PROVIDER=local-whisper`. Railway passes variables to the build as build arguments, so the image then includes Whisper (bigger and slower).
4. Settings: no public networking (the worker makes outbound calls only). Restart policy: Always. Resources: at least 2 vCPU and 4 GB RAM. First cuts render one clip at a time with FFmpeg capped at `FFMPEG_THREADS` (default 2) threads per decoder, so a film peaks around 0.5 GB; without the cap FFmpeg sizes itself to every CPU on the host and a first cut needed over 3 GB. Each film is also capped at `RENDER_MAX_BYTES` (default 22 MB, or 80 MB with `STORAGE_DRIVER=r2`, so both films fit one package under the Free plan's 50 MB object limit) by a video bitrate ceiling; raise it with a larger storage limit.
5. Deploy, then check the logs for the worker's start line. Within a minute the editor header should say "Processing online" (the worker writes a heartbeat every 30 seconds). A story's "Check footage" job should finish within a minute of an upload.

`GET /api/health` on the web app returns 200 with `{database, processing, waitingJobs, oldestWaitingMinutes}` while the worker is alive, and 503 when the database can't be reached or no worker has been seen for three minutes. Point an uptime monitor at it.

Fly.io works the same way with `fly launch --dockerfile apps/worker/Dockerfile --no-public-ips` and `fly secrets set` for the keys.

## Storage on Cloudflare R2

Supabase Free refuses any file over 50 MB. With `STORAGE_DRIVER=r2`, footage, films and packages go to a private Cloudflare R2 bucket instead. Browsers only ever get short-lived signed links, made on the server. Phone uploads go straight from the phone to R2 in 8 MB parts, so a dropped connection resumes. Files saved before the switch still open from Supabase. The database stays on Supabase.

1. Bucket: `story-studio-media` (private; leave public access off).
2. Cloudflare dashboard > R2 > Manage API tokens > Create API token: permission "Object Read & Write", apply to the `story-studio-media` bucket only. Keep the Access Key ID and Secret Access Key, and note the Account ID shown on the R2 overview page. The secret is shown once; don't paste it anywhere but steps 4 and 5.
3. Bucket > Settings > CORS policy, so phones can send parts straight to R2 (use your site's address):
   ```json
   [{ "AllowedOrigins": ["https://story-studio-khaki.vercel.app"], "AllowedMethods": ["PUT", "GET", "HEAD"], "AllowedHeaders": ["content-type"], "ExposeHeaders": ["ETag"], "MaxAgeSeconds": 3600 }]
   ```
4. Vercel > Settings > Environment Variables (Production): `STORAGE_DRIVER=r2`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (mark it Sensitive), `R2_BUCKET=story-studio-media`. Raise `MAX_UPLOAD_BYTES`, for example `2147483648` (2 GB). Redeploy.
5. Railway worker > Variables: the same five `STORAGE_DRIVER`/`R2_*` values. Redeploy.

`npx tsx scripts/studio/e2e-r2.ts` checks the whole path against a local S3 stand-in (see its header).

## Open demo (no sign-in)

With `OPEN_DEMO=1` the site opens on "RECAP team or a member organisation" and every visitor is signed in, on the server, as one shared demo account. Visitors can make stories, send filming links, upload and review, but only inside the demo organisations.

1. In Supabase (Authentication > Users > Add user), create the demo user yourself with a long random password. Copy its user id.
2. Apply migration `20261215010000_open_demo_scope.sql` (`npx supabase db push --remote`).
3. `npm run open-demo-account:hosted -- <user-id>`. This makes the account a RECAP editor limited to the illustrative organisations from the new-story flow. It never creates users.
4. In Vercel, set `OPEN_DEMO=1`, `OPEN_DEMO_EMAIL` and `OPEN_DEMO_PASSWORD` (server only, never `NEXT_PUBLIC_`). Optional: `OPEN_DEMO_STORIES_PER_DAY` (default 20) and `MAX_FILES_PER_STORY` (for example 12). Redeploy.
5. On the Railway worker, set `WORKER_DAILY_CUT_CAP` (for example 20). Past that number of first cuts and revisions in a UTC day, jobs wait until the next day.

What contains it:
- Row-level security is the boundary, because a visitor holds the demo session token. The scoped account sees and edits only its organisations, can't change organisation settings or brands, and can't delete anything (restrictive policies).
- Daily caps on new stories (web) and on first cuts and revisions (worker). Uploads stay under `MAX_UPLOAD_BYTES`.
- Canva connect and settings are closed, and no Canva jobs are queued from the demo.

What it doesn't contain:
- Visitors share one account, so anything one visitor adds is visible to the others.
- Notification emails still go to RECAP editors (and to an organisation's reviewer emails, which visitors can't change). Leave `RESEND_API_KEY` unset on the worker if that's unwanted.
- Supabase limits password sign-ins per IP, and every new visitor is one sign-in from Vercel. Fine for a demo, not for heavy traffic.

## Voiceover and music

Migration `20261215020000_voiceover_music.sql` (additive) lets media be a `voiceover` or `music` file and adds `stories.music_url` / `music_rights`. Run `npx supabase db push --remote` before deploying the web app and worker.

- Ticking **Voiceover** under Video puts a script in the brief (from the commissioner's own words; editable). The upload page shows it with an opening and a closing slot. The first cut plays the opening before the first interview answer and the closing before the end card, over supporting pictures (or a plain brand card), never over someone's face. Captions come from the recording's transcript, or the script if it can't be transcribed.
- Ticking **Music** adds a music upload (the uploader must confirm the right to use it) and a music link on the story page. The music loops to the film's length, sits at -18 dB and dips a further 10 dB under speech.
- The worker fetches a music link itself: https only, every address it connects to must be public (checked at connect time, on each of up to 3 redirects), the response must be audio, at most 60 MB and 60 s. Web pages (YouTube, Spotify) are refused with a plain message; an uploaded file always wins over a link.

## Before anyone outside the team uses it

- [ ] Supabase Pro plan and a 5 GB file limit (or keep demos to clips under 50 MB).
- [ ] Site URL and Redirect URLs set to the deployed address.
- [ ] Canva redirect URL for the deployed address added to the Canva integration.
- [ ] `APP_URL` set to the deployed address (contributor links and the Canva callback use it).
- [ ] Spend limits set on the OpenAI and Anthropic accounts. Processing only starts from signed contributor links that an editor created.
- [ ] Backups: Supabase Pro has daily backups. Free has none.
