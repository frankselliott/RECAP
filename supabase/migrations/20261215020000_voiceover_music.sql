-- Voiceover and music (additive).
-- media.role gains 'voiceover' and 'music' (sound-only files the first cut mixes in);
-- stories gain a music link, with who confirmed the right to use it.

alter table media drop constraint if exists media_role_check;
alter table media add constraint media_role_check
  check (role in ('interview', 'supporting', 'document', 'voiceover', 'music'));

alter table stories add column if not exists music_url text
  check (music_url is null or (music_url ~ '^https://' and length(music_url) <= 1000));
alter table stories add column if not exists music_rights text
  check (music_rights is null or length(music_rights) <= 300);
