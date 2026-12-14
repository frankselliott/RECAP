-- Focused revisions render a new version from the stored editorial plan.
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('check-media', 'first-cut', 'package', 'canva', 'revise'));
