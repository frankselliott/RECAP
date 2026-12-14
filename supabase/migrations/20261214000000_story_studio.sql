-- RECAP Story Studio: core schema.
-- Three configuration layers are kept separate: story formats (code, reusable),
-- association profiles (rows here), individual stories (rows here).
-- Nothing association-specific is hardcoded in the application.

create extension if not exists pgcrypto;

create table associations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  name text not null,
  country text,
  default_language text not null default 'en',
  -- Workspace separation: RECAP's own branded work can live in a separate workspace later.
  workspace text not null default 'associations' check (workspace in ('associations', 'recap')),
  production_notes text,           -- approved notes reused in future briefs
  illustrative boolean not null default false,
  created_at timestamptz not null default now()
);

create table brand_profiles (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references associations(id) on delete cascade,
  version int not null,
  profile jsonb not null,          -- validated by BrandProfileSchema in the app
  style_guide_path text,           -- uploaded reference only; never executed
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (association_id, version)
);

-- Three permission groups; a person may hold several.
create table memberships (
  user_id uuid not null references auth.users(id) on delete cascade,
  association_id uuid references associations(id) on delete cascade, -- null = all associations (RECAP editorial)
  roles text[] not null check (roles <@ array['recap_editor', 'association_reviewer']::text[] and cardinality(roles) > 0),
  created_at timestamptz not null default now(),
  unique (user_id, association_id)
);

create table stories (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references associations(id) on delete restrict,
  title text not null,
  format text not null,
  entry_point text not null check (entry_point in ('recap-identified', 'association-proposed', 'existing-material')),
  capture_method text not null check (capture_method in ('guided-phone', 'film-crew', 'remote-interview', 'existing-material')),
  request jsonb not null,
  status text not null default 'brief-draft' check (status in ('brief-draft', 'brief-approved', 'capturing', 'needs-material', 'first-cut-running', 'first-cut-ready', 'in-review', 'approved', 'failed')),
  priority text not null default 'supporting' check (priority in ('lead', 'supporting')),
  due_date date,
  responsible text,
  next_action text,
  illustrative boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table briefs (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  version int not null,
  content jsonb not null,          -- validated by BriefSchema
  generator text not null,
  model text,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (story_id, version)
);

create table shot_requirements (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  brief_id uuid not null references briefs(id) on delete cascade,
  key text not null,
  shot_type text not null,
  status text not null check (status in ('essential', 'helpful', 'optional')),
  what_to_film text not null,
  editorial_purpose text not null,
  supports_question_ids text[] not null default '{}',
  position int not null,
  waived_by uuid references auth.users(id),
  waived_reason text,
  unique (brief_id, key)
);

create table contributor_links (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  token_hash text not null unique,  -- sha256 of the secret; the secret itself is never stored
  label text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references auth.users(id),
  processing_consent_at timestamptz,
  submitted_at timestamptz,
  submission_version int not null default 0,
  created_at timestamptz not null default now()
);

create table media (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  association_id uuid not null references associations(id),
  link_id uuid references contributor_links(id) on delete set null,
  storage_path text not null unique,
  original_name text not null,
  size_bytes bigint,
  mime text,
  role text not null default 'supporting' check (role in ('interview', 'supporting', 'document')),
  speaker_name text,
  speaker_role text,
  description text,
  comment text,
  status text not null default 'uploading' check (status in ('uploading', 'uploaded', 'checking', 'checked', 'unusable', 'replaced')),
  check_report jsonb,
  classification jsonb,             -- suggested role/requirement, with source of the suggestion
  uploaded_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One clip can satisfy several requirements; several clips can satisfy one.
create table media_requirements (
  media_id uuid not null references media(id) on delete cascade,
  requirement_id uuid not null references shot_requirements(id) on delete cascade,
  primary key (media_id, requirement_id)
);

-- Durable job queue. dedupe_key makes triggers idempotent (e.g. one first cut per submitted media version).
create table jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('check-media', 'first-cut')),
  story_id uuid references stories(id) on delete cascade,
  dedupe_key text not null unique,
  payload jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts int not null default 0,
  max_attempts int not null default 3,
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  last_error text,
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_ready on jobs (status, run_after) where status in ('queued', 'running');

create table renders (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  job_id uuid references jobs(id),
  version int not null,
  method text not null check (method in ('ffmpeg', 'canva')),
  report jsonb not null,
  created_at timestamptz not null default now(),
  unique (story_id, version)
);

-- Claim the next ready job (skip-locked so several workers never take the same job;
-- a job whose worker died is reclaimed after its lock expires).
create or replace function claim_job(worker text, lock_seconds int default 1800)
returns setof jobs language plpgsql as $$
begin
  return query
  update jobs j set status = 'running', locked_at = now(), locked_by = worker, attempts = j.attempts + 1, updated_at = now()
  where j.id = (
    select id from jobs
    where (status = 'queued' and run_after <= now())
       or (status = 'running' and locked_at < now() - make_interval(secs => lock_seconds))
    order by created_at
    for update skip locked
    limit 1
  )
  returning j.*;
end $$;

-- ---------------------------------------------------------------- access control
create or replace function is_recap_editor() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where user_id = auth.uid() and 'recap_editor' = any(roles) and association_id is null)
$$;
create or replace function can_access(assoc uuid) returns boolean language sql stable security definer set search_path = public as $$
  select is_recap_editor() or exists (select 1 from memberships where user_id = auth.uid() and association_id = assoc)
$$;

alter table associations enable row level security;
alter table brand_profiles enable row level security;
alter table memberships enable row level security;
alter table stories enable row level security;
alter table briefs enable row level security;
alter table shot_requirements enable row level security;
alter table contributor_links enable row level security;
alter table media enable row level security;
alter table media_requirements enable row level security;
alter table jobs enable row level security;
alter table renders enable row level security;

create policy assoc_read on associations for select using (can_access(id));
create policy brand_read on brand_profiles for select using (can_access(association_id));
create policy own_memberships on memberships for select using (user_id = auth.uid() or is_recap_editor());
create policy story_rw on stories for all using (can_access(association_id)) with check (can_access(association_id));
create policy brief_rw on briefs for all using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
create policy req_rw on shot_requirements for all using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
create policy link_rw on contributor_links for all using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
create policy media_rw on media for all using (can_access(association_id));
create policy mreq_rw on media_requirements for all using (exists (select 1 from media m where m.id = media_id and can_access(m.association_id)));
create policy render_read on renders for select using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
-- jobs: service role only (no policy = no access for signed-in users).

-- Private media bucket; contributors upload through short-lived signed upload URLs issued by the server.
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 5368709120)
on conflict (id) do nothing;
