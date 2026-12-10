-- A save with no edit time comes from a client older than the tombstone rule
-- in 20261210152603_sync_integrity. Treating its missing time as "oldest
-- possible" dropped every note such a client restored after deleting it, so
-- it is let through, as it was before that rule existed. Saves that carry an
-- edit time are judged as before: dropped when the note was deleted later.
create or replace function public.journal_skip_deleted()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.client_at is not null and exists (
    select 1 from public.journal_tombstones t
    where t.user_id = new.user_id and t.id = new.id
      and t.deleted_at >= new.client_at
  ) then
    return null;
  end if;
  return new;
end;
$$;

revoke all on function public.journal_skip_deleted() from public, anon, authenticated;
