-- UX test fixes (14 Dec 2026).
-- No new tables, so no new grants beyond the association-settings writes below.

-- B1: a repeated "Create story" submit opens the story the first submit made.
alter table stories add column idempotency_key uuid;
create unique index stories_created_by_idempotency_key on stories (created_by, idempotency_key) where idempotency_key is not null;

-- B2: every story always shows a next action. Code paths set their own; this fills any gap.
create or replace function story_default_next_action(s text) returns text language sql immutable as $$
  select case s
    when 'brief-draft' then 'Review and approve the brief'
    when 'brief-approved' then 'Share the brief with whoever is filming'
    when 'capturing' then 'Waiting for footage'
    when 'needs-material' then 'Ask the contributor for the missing shots'
    when 'first-cut-running' then 'First cut in production'
    when 'first-cut-ready' then 'Review the first cut'
    when 'in-review' then 'Finish the review'
    when 'changes-requested' then 'Make the requested changes'
    when 'awaiting-association' then 'Waiting for the association''s reviewer'
    when 'awaiting-featured-org' then 'Waiting for the featured organisation'
    when 'approved' then 'Make the publication package'
    when 'packaged' then 'Download the publication package'
    when 'failed' then 'Try the first cut again'
    else 'Open the story'
  end
$$;
create or replace function stories_fill_next_action() returns trigger language plpgsql as $$
begin
  if new.next_action is null or btrim(new.next_action) = '' or (tg_op = 'UPDATE' and new.status is distinct from old.status and new.next_action is not distinct from old.next_action) then
    new.next_action := story_default_next_action(new.status);
  end if;
  return new;
end $$;
create trigger stories_next_action before insert or update on stories for each row execute function stories_fill_next_action();
update stories set next_action = story_default_next_action(status) where next_action is null or btrim(next_action) = '';

-- B4: association settings, editable in the app by RECAP editors.
alter table associations add column default_currency text not null default 'AUD' check (default_currency ~ '^[A-Z]{3}$');
alter table associations add column reviewer_emails text[] not null default '{}';
create policy assoc_update on associations for update using (is_recap_editor()) with check (is_recap_editor());
create policy brand_insert on brand_profiles for insert with check (is_recap_editor());
grant update (name, country, website, cta_headline, cta_action, production_notes, default_currency, reviewer_emails) on associations to authenticated;
grant insert on brand_profiles to authenticated;
