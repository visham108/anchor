-- Sync that cannot lose a record.
--
-- Four changes, all found by the December review (C2, I2, I5, P17, P21):
--
-- 1. Notes are keyed by account and id, as days and boxes already are. Keyed
--    by id alone, a note one account held blocked the same note in another,
--    and the refusal jammed that device's queue.
-- 2. Each row carries the time its edit was made on the device, and an older
--    edit that arrives late leaves a newer row alone instead of replacing it.
--    Deleted notes are remembered, so a stale save cannot bring one back.
-- 3. A restore or import replaces the record in one transaction. It used to
--    be a dozen separate requests, and a refusal halfway left the account
--    with its days deleted and its notes gone.
-- 4. Rights the signed-in role never uses are taken away.

-- 1 ───────────────────────────────────────────────────────────────────────

alter table public.journal_entries
  drop constraint journal_entries_pkey,
  add primary key (user_id, id);

-- 2 ───────────────────────────────────────────────────────────────────────

alter table public.settings        add column client_at timestamptz;
alter table public.days            add column client_at timestamptz;
alter table public.journal_entries add column client_at timestamptz;

-- Runs before `touch_*` (triggers fire in name order) and, by returning null,
-- skips the update and every trigger after it. A row written by an older
-- client, with no time, is always accepted, as before.
create or replace function public.keep_newer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.client_at is not null and old.client_at is not null
     and new.client_at < old.client_at then
    return null;
  end if;
  return new;
end;
$$;

create trigger keep_newer_settings before update on public.settings
  for each row execute function public.keep_newer();
create trigger keep_newer_days before update on public.days
  for each row execute function public.keep_newer();
create trigger keep_newer_journal before update on public.journal_entries
  for each row execute function public.keep_newer();

create table public.journal_tombstones (
  user_id    uuid not null references auth.users (id) on delete cascade,
  id         uuid not null,
  deleted_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.journal_tombstones enable row level security;
alter table public.journal_tombstones force row level security;
create policy "own tombstones" on public.journal_tombstones
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
revoke all on public.journal_tombstones from anon;

create or replace function public.journal_remember_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.journal_tombstones (user_id, id, deleted_at)
  values (old.user_id, old.id, now())
  on conflict (user_id, id) do update set deleted_at = excluded.deleted_at;
  return old;
end;
$$;

create trigger journal_remember_delete after delete on public.journal_entries
  for each row execute function public.journal_remember_delete();

-- A save of a note deleted after that save was made is dropped. An edit made
-- after the delete, which a person typed knowing what they were doing, goes in.
create or replace function public.journal_skip_deleted()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.journal_tombstones t
    where t.user_id = new.user_id and t.id = new.id
      and t.deleted_at >= coalesce(new.client_at, '-infinity'::timestamptz)
  ) then
    return null;
  end if;
  return new;
end;
$$;

create trigger journal_skip_deleted before insert on public.journal_entries
  for each row execute function public.journal_skip_deleted();

-- A note's `updated_at` is the client's: when its words last changed. The
-- touch trigger moved it on every update, so pinning a note marked it edited.
drop trigger if exists touch_journal on public.journal_entries;

-- 3 ───────────────────────────────────────────────────────────────────────

-- `snap` holds rows already in this schema's shape:
--   { config: {...}, activities: [...], days: [...], journal: [...] }
-- Security invoker: it runs as the caller, under the same row-level security
-- as every other write, and only ever touches the caller's own rows.
create or replace function public.replace_snapshot(snap jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.settings (user_id, config, client_at)
  values (uid, coalesce(snap -> 'config', '{}'::jsonb), now())
  on conflict (user_id) do update set config = excluded.config, client_at = excluded.client_at;

  delete from public.activities
  where user_id = uid
    and id not in (select a ->> 'id' from jsonb_array_elements(coalesce(snap -> 'activities', '[]')) a);

  insert into public.activities (user_id, id, name, description, category, min_work, min_off, position, enabled)
  select uid, r.id, r.name, coalesce(r.description, ''), r.category,
         coalesce(r.min_work, 0), coalesce(r.min_off, 0), coalesce(r.position, 0), coalesce(r.enabled, true)
  from jsonb_populate_recordset(null::public.activities, coalesce(snap -> 'activities', '[]')) r
  on conflict (user_id, id) do update set
    name = excluded.name, description = excluded.description, category = excluded.category,
    min_work = excluded.min_work, min_off = excluded.min_off,
    position = excluded.position, enabled = excluded.enabled;

  delete from public.days where user_id = uid;
  insert into public.days (user_id, date, day_type, is_off, gym_off, log, wake_at, sleep_at,
                           japa_rounds, morning_program, blooped, bloop_note, legacy_scores, client_at)
  select uid, r.date, coalesce(r.day_type, 'reg'), r.is_off, coalesce(r.gym_off, false),
         coalesce(r.log, '{}'), r.wake_at, r.sleep_at, r.japa_rounds, coalesce(r.morning_program, '{}'),
         coalesce(r.blooped, false), coalesce(r.bloop_note, ''), r.legacy_scores, now()
  from jsonb_populate_recordset(null::public.days, coalesce(snap -> 'days', '[]')) r;

  delete from public.journal_entries where user_id = uid;
  -- The notes being restored are wanted again, whatever was deleted before.
  delete from public.journal_tombstones
  where user_id = uid
    and id in (select (e ->> 'id')::uuid from jsonb_array_elements(coalesce(snap -> 'journal', '[]')) e);
  insert into public.journal_entries (id, user_id, at, date, title, body, tags, mood, pinned,
                                      created_at, updated_at, client_at)
  select r.id, uid, r.at, r.date, coalesce(r.title, ''), coalesce(r.body, ''), coalesce(r.tags, '{}'),
         r.mood, coalesce(r.pinned, false), coalesce(r.created_at, now()), coalesce(r.updated_at, now()), now()
  from jsonb_populate_recordset(null::public.journal_entries, coalesce(snap -> 'journal', '[]')) r;
end;
$$;

revoke all on function public.replace_snapshot(jsonb) from public, anon;
grant execute on function public.replace_snapshot(jsonb) to authenticated;

revoke all on function public.keep_newer()              from public, anon, authenticated;
revoke all on function public.journal_remember_delete() from public, anon, authenticated;
revoke all on function public.journal_skip_deleted()    from public, anon, authenticated;

-- 4 ───────────────────────────────────────────────────────────────────────

-- TRUNCATE ignores row-level security; nothing in Anchor needs it, or these.
revoke truncate, trigger, references on all tables in schema public from authenticated;
-- The check constraint runs as the writing role, which is `authenticated`;
-- a signed-out caller has no row to write and no need of the function.
revoke execute on function public.log_values_sane(jsonb) from anon;
