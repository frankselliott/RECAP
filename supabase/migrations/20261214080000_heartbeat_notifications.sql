-- Critique follow-up: show whether processing is running, and tell people when something happens.

-- The worker records that it is alive. Read by the server only (service role).
create table worker_heartbeats (
  worker_id text primary key,
  seen_at timestamptz not null default now(),
  started_at timestamptz not null default now()
);
alter table worker_heartbeats enable row level security;
grant select, insert, update, delete on worker_heartbeats to service_role;

-- "First cut ready", "Something needs attention" and similar, written by a trigger whenever a
-- story's status changes, so every code path notifies. Shown in the app; emailed when configured.
create table notifications (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references stories(id) on delete cascade,
  kind text not null check (kind in ('first-cut-ready', 'needs-attention', 'awaiting-association', 'approved', 'packaged')),
  title text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  email_status text not null default 'pending' check (email_status in ('pending', 'sent', 'not-configured', 'failed')),
  emailed_at timestamptz
);
create index notifications_recent on notifications (created_at desc);
alter table notifications enable row level security;
create policy notifications_read on notifications for select using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
create policy notifications_mark_read on notifications for update using (exists (select 1 from stories s where s.id = story_id and can_access(s.association_id)));
grant select, insert, update, delete on notifications to service_role;
grant select on notifications to authenticated;
grant update (read_at) on notifications to authenticated;

create or replace function stories_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare k text; t text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  k := case new.status
    when 'first-cut-ready' then 'first-cut-ready'
    when 'failed' then 'needs-attention'
    when 'needs-material' then 'needs-attention'
    when 'awaiting-association' then 'awaiting-association'
    when 'approved' then 'approved'
    when 'packaged' then 'packaged'
    else null end;
  if k is null then return new; end if;
  t := case k
    when 'first-cut-ready' then 'First cut ready: '
    when 'needs-attention' then 'Something needs attention: '
    when 'awaiting-association' then 'Sent to the association: '
    when 'approved' then 'Signed off: '
    else 'Package ready: ' end || new.title;
  insert into notifications (story_id, kind, title) values (new.id, k, left(t, 200));
  return new;
end $$;
create trigger stories_notify after insert or update of status on stories for each row execute function stories_notify();
