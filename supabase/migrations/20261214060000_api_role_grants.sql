-- Explicit table privileges for the API roles.
-- Newer hosted Supabase projects no longer give service_role and authenticated
-- select/insert/update/delete on new tables by default (the local stack still may), so without
-- these grants every API request fails with "permission denied" before row-level security runs.
-- Any later migration that creates a table must grant on it too.

-- Server and worker (secret key).
grant select, insert, update, delete on all tables in schema public to service_role;

-- Signed-in people: only what the row-level security policies already allow.
grant select on associations, brand_profiles, memberships, renders, approvals, packages, canva_outputs to authenticated;
grant select, insert on story_outcomes to authenticated;
grant select, insert, update, delete on
  stories, briefs, shot_requirements, contributor_links, media, media_requirements,
  review_comments, verification_items, review_links
  to authenticated;

-- jobs, canva_connections and canva_oauth_states stay server-only. anon gets nothing:
-- contributor and review links are resolved by the server.
