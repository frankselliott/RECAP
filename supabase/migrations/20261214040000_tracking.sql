-- Lightweight pilot tracking: budget, time and reported outcomes per story.

alter table stories add column currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$');
alter table stories add column budget_agreed numeric check (budget_agreed is null or budget_agreed >= 0);
alter table stories add column contractor_committed numeric check (contractor_committed is null or contractor_committed >= 0);
alter table stories add column spend_actual numeric check (spend_actual is null or spend_actual >= 0);
alter table stories add column processing_spend numeric check (processing_spend is null or processing_spend >= 0);
alter table stories add column contributor_hours numeric check (contributor_hours is null or contributor_hours >= 0);
alter table stories add column editorial_hours numeric check (editorial_hours is null or editorial_hours >= 0);
alter table stories add column published_on date;

-- What people reported after publication. Recorded as reported; it does not claim the story caused it.
create table story_outcomes (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  kind text not null check (kind in ('membership-enquiry', 'policy-engagement', 'business-conversation', 'media-pickup', 'other')),
  count int not null default 1 check (count between 1 and 100000),
  note text not null check (length(note) between 3 and 1000),
  reported_by text not null,
  reported_on date not null default current_date,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table story_outcomes enable row level security;
create policy so_read on story_outcomes for select using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
create policy so_write on story_outcomes for insert with check (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
