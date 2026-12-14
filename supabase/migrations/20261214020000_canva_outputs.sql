-- Canva integration supplement: connection, per-story outputs, association details used on cards.

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('check-media', 'first-cut', 'package', 'canva'));

-- Approved association details used on cards (never invented by Story Studio).
alter table associations add column website text;
alter table associations add column cta_headline text;
alter table associations add column cta_action text;

-- A figure a person has confirmed, with its source and period. Only this can appear on an impact card.
alter table stories add column confirmed_impact jsonb;

-- The Canva account Story Studio acts through (server only). Tokens are encrypted with
-- CANVA_TOKEN_KEY before they are stored; no policy grants any user access to this table.
create table canva_connections (
  id text primary key default 'default',
  sealed_tokens text not null,
  connected_by uuid references auth.users(id),
  connected_at timestamptz not null default now(),
  last_ok_at timestamptz,
  last_error text
);

create table canva_oauth_states (
  state_hash text primary key,
  sealed_verifier text not null,
  created_by uuid references auth.users(id),
  expires_at timestamptz not null
);

-- One row per generated (or deliberately not generated) Canva output, tied to a story and a render.
create table canva_outputs (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  render_id uuid not null references renders(id) on delete cascade,
  component_key text not null,
  component_version int not null,
  registry_version text not null,
  variant_design_id text,
  input_hash text,
  status text not null check (status in ('unavailable', 'blocked', 'failed', 'failed-validation', 'needs-visual-review', 'ready')),
  reused_from uuid references canva_outputs(id),
  design_id text,
  edit_url text,
  pages int[] not null default '{}',
  omitted jsonb not null default '[]',
  problems jsonb not null default '[]',
  warnings jsonb not null default '[]',
  previews jsonb not null default '{}',     -- page number -> private storage path
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create index canva_outputs_story on canva_outputs (story_id, component_key, created_at desc);

alter table canva_connections enable row level security;
alter table canva_oauth_states enable row level security;
alter table canva_outputs enable row level security;
create policy co_read on canva_outputs for select using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
-- Outputs are written by the worker and by server actions after role checks; no direct writes.
