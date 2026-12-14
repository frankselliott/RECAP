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
- **Behind a TLS-intercepting proxy.** Add `--secret id=extra_ca,src=<ca.crt>` to the build.

## Web app

- **Build.** `npm run build -w @studio/web` uses `next build --webpack`. Turbopack can't resolve the workspace packages' `.js`-suffixed imports.
- **Run.** Use `next start` on Node 22 with the variables above. `public/demo` holds the leadership demo's static files, about 4 MB.
- **Host.** Any host that runs a Node server works: a container platform, or a VM behind a TLS proxy. The app needs no filesystem writes.
- **Not yet chosen.** Choose the host together with how Anthropic auth will work: an API key or Workload Identity Federation.

## Before anyone outside the team uses it

- [ ] Supabase Pro plan and a 5 GB file limit (or keep demos to clips under 50 MB).
- [ ] Site URL and Redirect URLs set to the deployed address.
- [ ] Canva redirect URL for the deployed address added to the Canva integration.
- [ ] `APP_URL` set to the deployed address (contributor links and the Canva callback use it).
- [ ] Spend limits set on the OpenAI and Anthropic accounts. Processing only starts from signed contributor links that an editor created.
- [ ] Backups: Supabase Pro has daily backups. Free has none.
