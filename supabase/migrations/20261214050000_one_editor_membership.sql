-- One RECAP-wide membership (association_id null) per user. The table's unique (user_id, association_id)
-- does not cover nulls, so repeated grants could add duplicate rows.
delete from memberships m
using memberships d
where m.association_id is null and d.association_id is null
  and m.user_id = d.user_id and m.ctid > d.ctid;
create unique index memberships_one_global_per_user on memberships (user_id) where association_id is null;
