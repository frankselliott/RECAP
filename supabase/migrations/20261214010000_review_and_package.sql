-- Gate 4: editorial review, approvals, verification and the publication package.

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('check-media', 'first-cut', 'package'));

alter table stories drop constraint stories_status_check;
alter table stories add constraint stories_status_check check (status in (
  'brief-draft', 'brief-approved', 'capturing', 'needs-material', 'first-cut-running', 'first-cut-ready',
  'in-review', 'changes-requested', 'awaiting-association', 'awaiting-featured-org', 'approved', 'packaged', 'failed'));

-- Timecoded review notes on one render.
create table review_comments (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  render_id uuid not null references renders(id) on delete cascade,
  at_sec numeric check (at_sec is null or at_sec >= 0),
  body text not null check (length(body) between 1 and 2000),
  author_id uuid references auth.users(id),
  author_label text not null,          -- shown name; featured-org reviewers have no account
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

-- Figures that contradict the brief or that the brief does not support (from the first-cut report).
create table verification_items (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  render_id uuid not null references renders(id) on delete cascade,
  kind text not null check (kind in ('contradiction', 'unverified-figure')),
  message text not null,
  quote text not null,
  at_sec numeric,
  in_cut boolean not null,
  brief_statement text,
  resolution text,                     -- required wording of how it was confirmed
  resolved_by uuid references auth.users(id),
  resolved_at timestamptz
);

-- One row per decision. The latest decision per stage counts.
create table approvals (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  render_id uuid not null references renders(id) on delete cascade,
  stage text not null check (stage in ('editorial', 'association', 'featured-org')),
  decision text not null check (decision in ('approved', 'changes-requested')),
  note text,
  decided_by uuid references auth.users(id),
  decided_by_label text not null,
  created_at timestamptz not null default now()
);

-- Account-free review link for the organisation featured in the story (scoped to one render).
create table review_links (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  render_id uuid not null references renders(id) on delete cascade,
  token_hash text not null unique,
  organisation text not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table packages (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  render_id uuid not null references renders(id) on delete cascade,
  storage_path text not null,
  manifest jsonb not null,
  created_at timestamptz not null default now()
);

alter table review_comments enable row level security;
alter table verification_items enable row level security;
alter table approvals enable row level security;
alter table review_links enable row level security;
alter table packages enable row level security;

create policy rc_rw on review_comments for all using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id))) with check (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
create policy vi_rw on verification_items for all using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
create policy ap_read on approvals for select using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
-- Approvals are written by the server after checking the reviewer's role; no direct inserts.
create policy rl_rw on review_links for all using (exists (select 1 from stories s where s.id = story_id and is_recap_editor()));
create policy pk_read on packages for select using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
