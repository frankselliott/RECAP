-- Open demo: a RECAP editor account that is limited to a few associations.
--
-- In the open demo every visitor is signed in as one shared account, and the session token
-- reaches their browser, so row-level security (not the app) is the real boundary. An editor
-- listed here sees and edits only the associations listed for them, cannot change association
-- settings or brands, and cannot delete anything. Editors not listed here are unaffected.
-- Additive: one new table, functions replaced with the same signatures, policies tightened.

create table if not exists editor_scopes (
  user_id uuid not null references auth.users (id) on delete cascade,
  association_id uuid not null references associations (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, association_id)
);
alter table editor_scopes enable row level security;
-- Server only. Read by the security-definer functions below; no policies for API roles.
grant select, insert, update, delete on editor_scopes to service_role;

create or replace function is_scoped_editor() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from editor_scopes where user_id = auth.uid())
$$;

create or replace function can_access(assoc uuid) returns boolean language sql stable security definer set search_path = public as $$
  select (is_recap_editor() and (not is_scoped_editor() or exists (select 1 from editor_scopes where user_id = auth.uid() and association_id = assoc)))
      or exists (select 1 from memberships where user_id = auth.uid() and association_id = assoc)
$$;

-- Policies that trusted any RECAP editor now leave scoped editors out (or in scope only).
drop policy if exists own_memberships on memberships;
create policy own_memberships on memberships for select using (user_id = auth.uid() or (is_recap_editor() and not is_scoped_editor()));
drop policy if exists rl_rw on review_links;
create policy rl_rw on review_links for all using (exists (select 1 from stories s where s.id = story_id and is_recap_editor() and can_access(s.association_id)));
drop policy if exists assoc_update on associations;
create policy assoc_update on associations for update using (is_recap_editor() and not is_scoped_editor()) with check (is_recap_editor() and not is_scoped_editor());
drop policy if exists brand_insert on brand_profiles;
create policy brand_insert on brand_profiles for insert with check (is_recap_editor() and not is_scoped_editor());

-- No deletes for scoped editors, whatever the permissive policies allow.
create policy no_delete_scoped on stories as restrictive for delete using (not is_scoped_editor());
create policy no_delete_scoped on briefs as restrictive for delete using (not is_scoped_editor());
create policy no_delete_scoped on shot_requirements as restrictive for delete using (not is_scoped_editor());
create policy no_delete_scoped on contributor_links as restrictive for delete using (not is_scoped_editor());
create policy no_delete_scoped on media as restrictive for delete using (not is_scoped_editor());
create policy no_delete_scoped on media_requirements as restrictive for delete using (not is_scoped_editor());
create policy no_delete_scoped on review_comments as restrictive for delete using (not is_scoped_editor());
create policy no_delete_scoped on verification_items as restrictive for delete using (not is_scoped_editor());
create policy no_delete_scoped on review_links as restrictive for delete using (not is_scoped_editor());
