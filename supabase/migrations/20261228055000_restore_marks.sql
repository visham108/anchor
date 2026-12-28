-- A restore keeps the lock and "everything entered" marks.
--
-- Both columns came after this function, which went on listing the ones it
-- knew: restoring a backup, or undoing a delete, while signed in left every
-- day unmarked. Otherwise as in 20261221093000.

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
  insert into public.days (user_id, date, day_type, is_off, gym_off, log, parallel, wake_at, sleep_at,
                           japa_rounds, morning_program, blooped, bloop_note, legacy_scores,
                           locked, entered, client_at)
  select uid, r.date, coalesce(r.day_type, 'reg'), r.is_off, coalesce(r.gym_off, false),
         coalesce(r.log, '{}'), coalesce(r.parallel, '{}'), r.wake_at, r.sleep_at, r.japa_rounds,
         coalesce(r.morning_program, '{}'),
         coalesce(r.blooped, false), coalesce(r.bloop_note, ''), r.legacy_scores,
         coalesce(r.locked, false), coalesce(r.entered, false), now()
  from jsonb_populate_recordset(null::public.days, coalesce(snap -> 'days', '[]')) r;

  delete from public.journal_entries where user_id = uid;
  -- The notes being restored are wanted again, whatever was deleted before.
  delete from public.journal_tombstones
  where user_id = uid
    and id in (select (e ->> 'id')::uuid from jsonb_array_elements(coalesce(snap -> 'journal', '[]')) e);
  insert into public.journal_entries (id, user_id, at, date, title, body, tags, mood, pinned,
                                      created_at, updated_at, photos, place, weather, client_at)
  select r.id, uid, r.at, r.date, coalesce(r.title, ''), coalesce(r.body, ''), coalesce(r.tags, '{}'),
         r.mood, coalesce(r.pinned, false), coalesce(r.created_at, now()), coalesce(r.updated_at, now()),
         coalesce(r.photos, '[]'::jsonb), coalesce(r.place, ''), coalesce(r.weather, ''), now()
  from jsonb_populate_recordset(null::public.journal_entries, coalesce(snap -> 'journal', '[]')) r;
end;
$$;

revoke all on function public.replace_snapshot(jsonb) from public, anon;
grant execute on function public.replace_snapshot(jsonb) to authenticated;
