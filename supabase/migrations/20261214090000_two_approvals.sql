-- Critique: two approvals by default (RECAP editor, then the association). The featured
-- organisation agrees to publication on the contributor link at filming time; its own review
-- link is added only when an editor asks for it. No new tables.
alter table stories add column featured_org_review boolean not null default false;
alter table contributor_links add column featured_consent_at timestamptz;
-- Stories already waiting on a featured organisation keep that step.
update stories set featured_org_review = true where status = 'awaiting-featured-org'
  or exists (select 1 from approvals a where a.story_id = stories.id and a.stage = 'featured-org');
