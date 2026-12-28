-- Letting an AI app into the record, and no further than was allowed.
--
-- An app you connect signs in as you, so the "own rows" policies alone would
-- hand it everything. Two things here stop that:
--
-- 1. A sign-in that came through a connected app carries that app's id
--    (`client_id`). No table and no file answers such a sign-in at all.
-- 2. What an app can do is the handful of functions at the end. Each one looks
--    up what you allowed that app, and does nothing it was not allowed.
--
-- An AI that cannot open a browser to sign in uses a personal key instead. It
-- goes through the same functions and the same checks. Only the key's
-- fingerprint is kept, so reading this table gives nobody a key.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- 1 ───────────────────────────────────────────────────────────────────────

-- Restrictive: these are asked on top of the "own rows" policies, not instead.
do $$
declare t text;
begin
  foreach t in array array['profiles', 'settings', 'activities', 'days', 'journal_entries', 'journal_tombstones'] loop
    execute format(
      'create policy "not through a connected app" on public.%I as restrictive for all to authenticated
         using ((select auth.jwt()) ->> ''client_id'' is null)
         with check ((select auth.jwt()) ->> ''client_id'' is null)', t);
  end loop;
end;
$$;

create policy "journal photos: not through a connected app" on storage.objects
  as restrictive for all to authenticated
  using (bucket_id <> 'journal-photos' or (select auth.jwt()) ->> 'client_id' is null)
  with check (bucket_id <> 'journal-photos' or (select auth.jwt()) ->> 'client_id' is null);

-- 2 ───────────────────────────────────────────────────────────────────────

create table public.connected_apps (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind         text not null check (kind in ('app', 'key')),
  name         text not null check (length(name) between 1 and 80),
  -- An app is known by the id its sign-in carries; a key by its SHA-256.
  client_id    text,
  key_hash     text unique check (key_hash ~ '^[0-9a-f]{64}$'),
  see_figures  boolean not null default false,
  can_log      boolean not null default false,
  read_journal boolean not null default false,
  can_set      boolean not null default false,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at   timestamptz,
  unique (user_id, client_id),
  check ((kind = 'app') = (client_id is not null)),
  check ((kind = 'key') = (key_hash is not null)),
  -- A key always ends; an app's sign-in is ended by disconnecting it.
  check (kind = 'app' or expires_at is not null),
  -- Adding to a day means reading what it already holds.
  check (see_figures or not (can_log or can_set))
);

alter table public.connected_apps enable row level security;
alter table public.connected_apps force row level security;

-- Only Anchor itself may change this list: an app cannot widen its own way in.
create policy "own connected apps" on public.connected_apps
  for all to authenticated
  using ((select auth.uid()) = user_id and (select auth.jwt()) ->> 'client_id' is null)
  with check ((select auth.uid()) = user_id and (select auth.jwt()) ->> 'client_id' is null);

revoke all on public.connected_apps from public, anon, authenticated;
grant select (id, user_id, kind, name, client_id, see_figures, can_log, read_journal, can_set, created_at, last_used_at, expires_at)
  on public.connected_apps to authenticated;
grant insert (kind, name, client_id, key_hash, see_figures, can_log, read_journal, can_set, expires_at)
  on public.connected_apps to authenticated;
grant update (name, see_figures, can_log, read_journal, can_set) on public.connected_apps to authenticated;
grant delete on public.connected_apps to authenticated;

-- A note's `updated_at` is when its words last changed on the device. This is
-- when the row last changed here, which is what a device asks by to learn
-- what was added elsewhere while it was open.
alter table public.journal_entries add column changed_at timestamptz not null default now();
create function private.touch_changed_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.changed_at := now();
  return new;
end;
$$;
create trigger touch_changed before update on public.journal_entries
  for each row execute function private.touch_changed_at();

-- What each app changed and how it was before, so any of it can be undone.
-- Kept 30 days.
create table public.connector_changes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  app        text not null,
  at         timestamptz not null default now(),
  what       text not null check (what in ('day', 'note', 'boxes', 'settings')),
  -- The day's date or the note's id.
  key        text not null default '',
  -- The whole of it as it was; null when there was nothing.
  before     jsonb,
  added      boolean generated always as (before is null) stored,
  -- When it had last changed, before this and after it. An undo is only made
  -- while "after" still holds: past that, someone has changed it again.
  was_stamp  timestamptz,
  now_stamp  timestamptz
);
create index connector_changes_mine on public.connector_changes (user_id, at desc);
alter table public.connector_changes enable row level security;
alter table public.connector_changes force row level security;
create policy "own connector changes" on public.connector_changes
  for all to authenticated
  using ((select auth.uid()) = user_id and (select auth.jwt()) ->> 'client_id' is null)
  with check ((select auth.uid()) = user_id and (select auth.jwt()) ->> 'client_id' is null);
revoke all on public.connector_changes from public, anon, authenticated;
grant select, delete on public.connector_changes to authenticated;

-- What you delete in Anchor is gone, its history with it.
create function private.forget_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() = old.user_id and auth.jwt() ->> 'client_id' is null then
    delete from public.connector_changes
    where user_id = old.user_id and what = tg_argv[0] and key = to_jsonb(old) ->> tg_argv[1];
  end if;
  return old;
end;
$$;
create trigger forget_changes after delete on public.journal_entries
  for each row execute function private.forget_changes('note', 'id');
create trigger forget_changes after delete on public.days
  for each row execute function private.forget_changes('day', 'date');

-- Run daily.
create function private.forget_old_changes() returns void
language sql security definer set search_path = '' as $$
  delete from public.connector_changes where at < now() - interval '30 days';
$$;

-- 3 ───────────────────────────────────────────────────────────────────────

-- Which connection is asking, or a refusal. PT401 and PT403 reach the caller
-- as those HTTP statuses.
create function private.connection(p_key text, p_need text default null)
returns public.connected_apps
language plpgsql security definer set search_path = '' as $$
declare
  c public.connected_apps;
begin
  if p_key is not null then
    select * into c from public.connected_apps
    where kind = 'key' and key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex') and expires_at > now();
  elsif auth.uid() is not null and auth.jwt() ->> 'client_id' is not null then
    select * into c from public.connected_apps
    where kind = 'app' and user_id = auth.uid() and client_id = auth.jwt() ->> 'client_id';
  end if;
  if c.id is null then
    raise exception 'not connected' using errcode = 'PT401';
  end if;
  if (p_need = 'figures' and not c.see_figures)
     or (p_need = 'log' and not c.can_log)
     or (p_need = 'journal' and not c.read_journal)
     or (p_need = 'set' and not c.can_set)
     or (p_need = 'edit notes' and not (c.can_log and c.read_journal)) then
    raise exception 'not allowed: %', p_need using errcode = 'PT403';
  end if;
  if c.last_used_at is null or c.last_used_at < now() - interval '5 minutes' then
    update public.connected_apps set last_used_at = now() where id = c.id;
  end if;
  return c;
end;
$$;

create function private.remember(c public.connected_apps, p_what text, p_key text, p_before jsonb, p_was timestamptz, p_now timestamptz)
returns uuid language sql security definer set search_path = '' as $$
  insert into public.connector_changes (user_id, app, what, key, before, was_stamp, now_stamp)
  values (c.user_id, c.name, p_what, p_key, p_before, p_was, p_now) returning id
$$;

-- The date where the person is.
create function private.today_of(p_user uuid) returns date
language plpgsql stable security definer set search_path = '' as $$
begin
  return (now() at time zone coalesce((select s.config ->> 'timezone' from public.settings s where s.user_id = p_user), 'Asia/Kolkata'))::date;
exception when invalid_parameter_value then
  return (now() at time zone 'Asia/Kolkata')::date;
end;
$$;

-- No app deletes anything. A past day can be added to and corrected, but what
-- was recorded in it is never taken off: this names what would be. Today is
-- still being written, so there anything can be cleared.
create function private.taken_off(was public.days, d public.days) returns text
language sql immutable set search_path = '' as $$
  select nullif(concat_ws(', ',
    case when exists (select 1 from jsonb_each_text(was.log) l where l.value::numeric > 0 and coalesce((d.log ->> l.key)::numeric, 0) <= 0) then 'time in a box' end,
    case when was.japa_rounds > 0 and coalesce(d.japa_rounds, 0) <= 0 then 'japa rounds' end,
    case when was.wake_at is not null and d.wake_at is null then 'the wake time' end,
    case when was.sleep_at is not null and d.sleep_at is null then 'the bed time' end,
    case when was.is_off is not null and d.is_off is null then 'the kind of day' end,
    case when exists (select 1 from jsonb_each(was.morning_program) m
      where m.value not in ('false', 'null', '0') and coalesce(d.morning_program -> m.key, 'null') in ('false', 'null', '0')) then 'a part of the morning program' end,
    case when was.blooped and not d.blooped then 'a bloop' end,
    case when btrim(was.bloop_note) <> '' and btrim(d.bloop_note) = '' then 'the words about a bloop' end), '')
$$;
create function private.keep_past(was public.days, d public.days) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.taken_off(was, d) is not null and was.date < private.today_of(was.user_id) then
    raise exception '%', private.taken_off(was, d) using errcode = 'PT422';
  end if;
end;
$$;

-- What this connection may do.
create function public.connector_open(p_key text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.connected_apps := private.connection(p_key);
begin
  return jsonb_build_object('name', c.name, 'see_figures', c.see_figures, 'can_log', c.can_log, 'read_journal', c.read_journal, 'can_set', c.can_set);
end;
$$;

-- The settings, boxes and days, as the app holds them. What was written about
-- a bloop is prose, so it comes only with the journal.
create function public.connector_record(p_key text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.connected_apps := private.connection(p_key, 'figures');
begin
  return jsonb_build_object(
    'config', (select s.config from public.settings s where s.user_id = c.user_id),
    'activities', coalesce((
      select jsonb_agg(to_jsonb(a) - 'user_id' - 'updated_at' order by a.position)
      from public.activities a where a.user_id = c.user_id), '[]'),
    'days', coalesce((
      select jsonb_agg(
        (to_jsonb(d) - 'user_id' - 'client_at' - 'legacy_scores')
        || case when c.read_journal then '{}'::jsonb else '{"bloop_note": ""}'::jsonb end
        order by d.date)
      from public.days d where d.user_id = c.user_id), '[]'));
end;
$$;

-- Changes some of one day, leaving the rest of it as it is. `p_seen` is the
-- `updated_at` the caller read, or null for a day not yet kept: if the day has
-- changed since, nothing is written and the caller reads it again. Every
-- function that changes something answers with the id that undoes it.
create function public.connector_save_day(p_date date, p_change jsonb, p_seen timestamptz default null, p_key text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.connected_apps := private.connection(p_key, 'log');
  d public.days;
  held public.days;
  was jsonb;
  was_at timestamptz;
  allowed constant text[] := array['day_type', 'is_off', 'gym_off', 'log', 'parallel', 'locked', 'entered', 'wake_at',
    'sleep_at', 'japa_rounds', 'morning_program', 'blooped', 'bloop_note'];
begin
  if exists (select 1 from jsonb_object_keys(p_change) k where k <> all (allowed)) then
    raise exception 'unknown field' using errcode = 'PT400';
  end if;
  -- Words about a bloop are read with the journal, so they are written with it.
  -- Without it they can only be cleared, along with the bloop.
  if coalesce(p_change ->> 'bloop_note', '') <> '' and not c.read_journal then
    raise exception 'not allowed: bloop note' using errcode = 'PT403';
  end if;
  insert into public.days (user_id, date) values (c.user_id, p_date) on conflict do nothing;
  if found then
    select * into d from public.days where user_id = c.user_id and date = p_date for update;
  else
    select * into d from public.days where user_id = c.user_id and date = p_date for update;
    if p_seen is null or d.updated_at <> p_seen then
      raise exception 'the day has changed' using errcode = 'PT409';
    end if;
    was := to_jsonb(d);
    was_at := d.updated_at;
  end if;
  held := d;
  d := jsonb_populate_record(d, p_change);
  perform private.keep_past(held, d);
  update public.days set
    day_type = d.day_type, is_off = d.is_off, gym_off = d.gym_off, log = d.log, parallel = d.parallel,
    locked = d.locked, entered = d.entered, wake_at = d.wake_at, sleep_at = d.sleep_at, japa_rounds = d.japa_rounds,
    morning_program = d.morning_program, blooped = d.blooped, bloop_note = d.bloop_note,
    -- Past the last edit even when that came from a clock running fast, or
    -- the newer-edit rule would drop this one without a word.
    client_at = greatest(now(), d.client_at + interval '1 millisecond')
  where user_id = c.user_id and date = p_date
  returning updated_at into d.updated_at;
  return private.remember(c, 'day', p_date::text, was, was_at, d.updated_at);
end;
$$;

-- Lower case with the accents taken off, as the app's own search reads, so
-- "seva" finds "sevā".
create function private.fold(t text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(normalize(lower(t), nfd), '[\u0300-\u036f]', '', 'g')
$$;

-- Notes, newest first; or one, by its id. Every word asked for must appear.
create function public.connector_notes(
  p_query text default null, p_from date default null, p_to date default null, p_tag text default null,
  p_id uuid default null, p_limit integer default 20, p_key text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.connected_apps := private.connection(p_key, 'journal');
  words text[] := array_remove(regexp_split_to_array(private.fold(btrim(coalesce(p_query, ''))), '[\s#]+'), '');
begin
  return coalesce((
    select jsonb_agg(to_jsonb(n) order by n.at desc) from (
      select e.id, e.at, e.date, e.title, e.body, e.tags, e.mood, e.place, e.weather, e.pinned, e.changed_at,
             coalesce(jsonb_array_length(e.photos), 0) as attachments
      from public.journal_entries e
      where e.user_id = c.user_id
        and (p_id is null or e.id = p_id)
        and (p_from is null or e.date >= p_from)
        and (p_to is null or e.date <= p_to)
        and (p_tag is null or private.fold(p_tag) in (select private.fold(t) from unnest(e.tags) t))
        and not exists (
          select 1 from unnest(words) w
          where strpos(private.fold(concat_ws(' ', e.title, e.body, array_to_string(e.tags, ' '), e.place, e.weather)), w) = 0)
      order by e.at desc
      limit least(greatest(coalesce(p_limit, 20), 1), 50)
    ) n), '[]');
end;
$$;

create function public.connector_add_note(p_id uuid, p_date date, p_title text, p_body text,
  p_tags text[] default '{}', p_mood smallint default null, p_at timestamptz default now(), p_key text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.connected_apps := private.connection(p_key, 'log');
begin
  insert into public.journal_entries (id, user_id, at, date, title, body, tags, mood, client_at)
  values (p_id, c.user_id, p_at, p_date, p_title, p_body, coalesce(p_tags, '{}'), p_mood, now());
  return private.remember(c, 'note', p_id::text, null, null, now());
end;
$$;

-- Changing a note takes the journal as well as the record: an app that cannot
-- read a note has no business rewriting it. No function deletes one, and none
-- leaves one empty.
create function public.connector_save_note(p_id uuid, p_change jsonb, p_seen timestamptz, p_key text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.connected_apps := private.connection(p_key, 'edit notes');
  e public.journal_entries;
  n public.journal_entries;
begin
  if exists (select 1 from jsonb_object_keys(p_change) k where k <> all (array['title', 'body', 'tags', 'mood', 'pinned'])) then
    raise exception 'unknown field' using errcode = 'PT400';
  end if;
  select * into e from public.journal_entries where user_id = c.user_id and id = p_id for update;
  if not found then raise exception 'no such note' using errcode = 'PT404'; end if;
  if p_seen is null or e.changed_at <> p_seen then raise exception 'the note has changed' using errcode = 'PT409'; end if;
  n := jsonb_populate_record(e, p_change);
  if btrim(e.body, E' \n\t') <> '' and btrim(n.body, E' \n\t') = '' then
    raise exception 'the words of a note' using errcode = 'PT422';
  end if;
  update public.journal_entries set
    title = n.title, body = n.body, tags = n.tags, mood = n.mood, pinned = n.pinned,
    updated_at = case when n.title <> e.title or n.body <> e.body then now() else e.updated_at end,
    client_at = greatest(now(), e.client_at + interval '1 millisecond')
  where user_id = c.user_id and id = p_id;
  return private.remember(c, 'note', p_id::text, to_jsonb(e), e.changed_at, now());
end;
$$;

-- The boxes given, by id; a box not given is left as it is, and none is removed.
create function public.connector_save_boxes(p_boxes jsonb, p_key text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.connected_apps := private.connection(p_key, 'set');
  was jsonb;
  was_at timestamptz;
begin
  select jsonb_agg(to_jsonb(a) - 'user_id'), max(a.updated_at) into was, was_at from public.activities a where a.user_id = c.user_id;
  insert into public.activities (user_id, id, name, description, category, min_work, min_off, position, enabled)
  select c.user_id, r.id, r.name, r.description, r.category, r.min_work, r.min_off, r.position, r.enabled
  from jsonb_populate_recordset(null::public.activities, p_boxes) r
  on conflict (user_id, id) do update set
    name = excluded.name, description = excluded.description, category = excluded.category,
    min_work = excluded.min_work, min_off = excluded.min_off, position = excluded.position, enabled = excluded.enabled;
  if (select count(*) > 60 or bool_or(length(a.id) > 40 or length(a.name) not between 1 and 200 or length(a.description) > 1000)
      from public.activities a where a.user_id = c.user_id) then
    raise exception 'past a limit' using errcode = 'PT400';
  end if;
  return private.remember(c, 'boxes', '', was, was_at, (select max(a.updated_at) from public.activities a where a.user_id = c.user_id));
end;
$$;

-- Anchor reads its settings as it finds them, so nothing it could not read may
-- get in this way.
create function private.setting_ok(k text, v jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case k
    when 'devoteeType' then v in ('"temple"', '"grhastha"')
    when 'immersionBasis' then v in ('"day"', '"waking"')
    when 'theme' then v in ('"system"', '"light"', '"dark"')
    when 'autoEkadasi' then jsonb_typeof(v) = 'boolean'
    when 'japaRoundsTarget' then case when jsonb_typeof(v) = 'number' then v::numeric between 1 and 200 and v::numeric = trunc(v::numeric) else false end
    when 'japaEkadasiRounds' then case when jsonb_typeof(v) = 'number' then v::numeric between 1 and 200 and v::numeric = trunc(v::numeric) else false end
    when 'minutesPerRound' then case when jsonb_typeof(v) = 'number' then v::numeric between 1 and 60 else false end
    when 'aratiMinutes' then case when jsonb_typeof(v) = 'number' then v::numeric between 0 and 900 else false end
    when 'offDays' then case when jsonb_typeof(v) = 'array' then jsonb_array_length(v) <= 7 and v <@ '[0, 1, 2, 3, 4, 5, 6]' else false end
    else false
  end
$$;

create function public.connector_save_settings(p_change jsonb, p_key text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.connected_apps := private.connection(p_key, 'set');
  s public.settings;
begin
  if exists (select 1 from jsonb_each(p_change) x where not private.setting_ok(x.key, x.value)) then
    raise exception 'not a setting, or not a value it takes' using errcode = 'PT400';
  end if;
  insert into public.settings (user_id) values (c.user_id) on conflict do nothing;
  select * into s from public.settings where user_id = c.user_id for update;
  update public.settings set config = s.config || p_change, client_at = greatest(now(), s.client_at + interval '1 millisecond')
  where user_id = c.user_id;
  return private.remember(c, 'settings', '', s.config, s.updated_at, now());
end;
$$;

-- What was changed through any app in the last 30 days, newest first: which
-- day or note, never its words.
create function public.connector_history(p_limit integer default 20, p_key text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.connected_apps := private.connection(p_key, 'figures');
begin
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select h.id, h.app, h.at, h.what, h.key, h.added
      from public.connector_changes h
      where h.user_id = c.user_id and h.at > now() - interval '30 days'
      order by h.at desc limit least(greatest(coalesce(p_limit, 20), 1), 50)
    ) x), '[]');
end;
$$;

-- Puts back what one change replaced. Refused when the same thing has been
-- changed again since, by an app or in Anchor, so an undo never takes away
-- more than the change it is for. Several are undone newest first. An app
-- asks with `p_by_app`, and may then not delete by undoing either: a note that
-- was added stays, and a past day keeps what it holds.
create function private.put_back(h public.connector_changes, p_by_app boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c record;
  d public.days;
  held public.days;
  e public.journal_entries;
  stamp timestamptz;
begin
  select h.user_id into c;
  if h.what = 'day' then
    select updated_at into stamp from public.days where user_id = c.user_id and date = h.key::date for update;
  elsif h.what = 'note' then
    select changed_at into stamp from public.journal_entries where user_id = c.user_id and id = h.key::uuid for update;
  elsif h.what = 'boxes' then
    select max(updated_at) into stamp from public.activities where user_id = c.user_id;
  else
    select updated_at into stamp from public.settings where user_id = c.user_id for update;
  end if;
  if stamp is distinct from h.now_stamp then
    raise exception 'changed again since' using errcode = 'PT409';
  end if;
  if p_by_app and h.what = 'note' and h.before is null then
    raise exception 'a note' using errcode = 'PT422';
  end if;

  if h.what = 'day' then
    select * into d from public.days where user_id = c.user_id and date = h.key::date;
    held := d;
    d := jsonb_populate_record(d, coalesce(h.before, '{"is_off": null, "gym_off": false, "log": {}, "parallel": {}, "locked": false,
      "entered": false, "wake_at": null, "sleep_at": null, "japa_rounds": null, "morning_program": {}, "blooped": false, "bloop_note": ""}'));
    if p_by_app then perform private.keep_past(held, d); end if;
    update public.days set
      day_type = d.day_type, is_off = d.is_off, gym_off = d.gym_off, log = d.log, parallel = d.parallel, locked = d.locked,
      entered = d.entered, wake_at = d.wake_at, sleep_at = d.sleep_at, japa_rounds = d.japa_rounds,
      morning_program = d.morning_program, blooped = d.blooped, bloop_note = d.bloop_note,
      client_at = greatest(now(), days.client_at + interval '1 millisecond')
    where user_id = c.user_id and date = h.key::date;
  elsif h.what = 'note' and h.before is null then
    delete from public.journal_entries where user_id = c.user_id and id = h.key::uuid;
  elsif h.what = 'note' then
    e := jsonb_populate_record(null::public.journal_entries, h.before);
    update public.journal_entries set
      title = e.title, body = e.body, tags = e.tags, mood = e.mood, pinned = e.pinned, updated_at = e.updated_at,
      client_at = greatest(now(), client_at + interval '1 millisecond')
    where user_id = c.user_id and id = e.id;
  elsif h.what = 'boxes' then
    delete from public.activities where user_id = c.user_id
      and id not in (select b ->> 'id' from jsonb_array_elements(coalesce(h.before, '[]')) b);
    update public.activities a set
      name = r.name, description = r.description, category = r.category, min_work = r.min_work, min_off = r.min_off,
      position = r.position, enabled = r.enabled
    from jsonb_populate_recordset(null::public.activities, coalesce(h.before, '[]')) r
    where a.user_id = c.user_id and a.id = r.id;
  else
    update public.settings set config = h.before, client_at = greatest(now(), client_at + interval '1 millisecond')
    where user_id = c.user_id;
  end if;

  -- The change before this one is now the latest again, and can be undone.
  update public.connector_changes
  set now_stamp = now()
  where user_id = c.user_id and what = h.what and key = h.key and id <> h.id and now_stamp = h.was_stamp;
  delete from public.connector_changes where id = h.id;
  return jsonb_build_object('what', h.what, 'key', h.key);
end;
$$;

create function public.connector_undo(p_id uuid, p_key text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.connected_apps := private.connection(p_key);
  h public.connector_changes;
begin
  select * into h from public.connector_changes
  where id = p_id and user_id = c.user_id and at > now() - interval '30 days' for update;
  if not found then raise exception 'no such change' using errcode = 'PT404'; end if;
  -- An app can undo only what it could have done.
  if not (case when h.what in ('boxes', 'settings') then c.can_set
               when h.what = 'day' or h.before is null then c.can_log
               else c.can_log and c.read_journal end) then
    raise exception 'not allowed: undo' using errcode = 'PT403';
  end if;
  return private.put_back(h, true);
end;
$$;

-- The same, asked for by you in Anchor.
create function public.undo_app_change(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare h public.connector_changes;
begin
  if auth.uid() is null or auth.jwt() ->> 'client_id' is not null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select * into h from public.connector_changes
  where id = p_id and user_id = auth.uid() and at > now() - interval '30 days' for update;
  if not found then raise exception 'no such change' using errcode = 'PT404'; end if;
  return private.put_back(h, false);
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;
-- `anon` too: a call with a personal key has no sign-in. Without a live key
-- it gets a refusal and nothing else.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'connector\_%' loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end;
$$;
revoke all on function public.undo_app_change(uuid) from public, anon;
grant execute on function public.undo_app_change(uuid) to authenticated;
