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
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at   timestamptz,
  unique (user_id, client_id),
  check ((kind = 'app') = (client_id is not null)),
  check ((kind = 'key') = (key_hash is not null)),
  -- A key always ends; an app's sign-in is ended by disconnecting it.
  check (kind = 'app' or expires_at is not null),
  -- Adding to a day means reading what it already holds.
  check (see_figures or not can_log)
);

alter table public.connected_apps enable row level security;
alter table public.connected_apps force row level security;

-- Only Anchor itself may change this list: an app cannot widen its own way in.
create policy "own connected apps" on public.connected_apps
  for all to authenticated
  using ((select auth.uid()) = user_id and (select auth.jwt()) ->> 'client_id' is null)
  with check ((select auth.uid()) = user_id and (select auth.jwt()) ->> 'client_id' is null);

revoke all on public.connected_apps from public, anon, authenticated;
grant select (id, user_id, kind, name, client_id, see_figures, can_log, read_journal, created_at, last_used_at, expires_at)
  on public.connected_apps to authenticated;
grant insert (kind, name, client_id, key_hash, see_figures, can_log, read_journal, expires_at)
  on public.connected_apps to authenticated;
grant update (name, see_figures, can_log, read_journal) on public.connected_apps to authenticated;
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
     or (p_need = 'journal' and not c.read_journal) then
    raise exception 'not allowed: %', p_need using errcode = 'PT403';
  end if;
  if c.last_used_at is null or c.last_used_at < now() - interval '5 minutes' then
    update public.connected_apps set last_used_at = now() where id = c.id;
  end if;
  return c;
end;
$$;

-- What this connection may do.
create function public.connector_open(p_key text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.connected_apps := private.connection(p_key);
begin
  return jsonb_build_object('name', c.name, 'see_figures', c.see_figures, 'can_log', c.can_log, 'read_journal', c.read_journal);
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
-- changed since, nothing is written and the caller reads it again.
create function public.connector_save_day(p_date date, p_change jsonb, p_seen timestamptz default null, p_key text default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  c public.connected_apps := private.connection(p_key, 'log');
  d public.days;
  allowed constant text[] := array['day_type', 'is_off', 'gym_off', 'log', 'parallel', 'entered', 'wake_at',
    'sleep_at', 'japa_rounds', 'morning_program', 'blooped', 'bloop_note'];
begin
  if exists (select 1 from jsonb_object_keys(p_change) k where k <> all (allowed)) then
    raise exception 'unknown field' using errcode = 'PT400';
  end if;
  insert into public.days (user_id, date) values (c.user_id, p_date) on conflict do nothing;
  if found then
    select * into d from public.days where user_id = c.user_id and date = p_date for update;
  else
    select * into d from public.days where user_id = c.user_id and date = p_date for update;
    if p_seen is null or d.updated_at <> p_seen then
      raise exception 'the day has changed' using errcode = 'PT409';
    end if;
  end if;
  d := jsonb_populate_record(d, p_change);
  update public.days set
    day_type = d.day_type, is_off = d.is_off, gym_off = d.gym_off, log = d.log, parallel = d.parallel,
    entered = d.entered, wake_at = d.wake_at, sleep_at = d.sleep_at, japa_rounds = d.japa_rounds,
    morning_program = d.morning_program, blooped = d.blooped, bloop_note = d.bloop_note,
    -- Past the last edit even when that came from a clock running fast, or
    -- the newer-edit rule would drop this one without a word.
    client_at = greatest(now(), d.client_at + interval '1 millisecond')
  where user_id = c.user_id and date = p_date
  returning updated_at into d.updated_at;
  return d.updated_at;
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
      select e.id, e.at, e.date, e.title, e.body, e.tags, e.mood, e.place, e.weather,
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
  return p_id;
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;
revoke all on function public.connector_open(text), public.connector_record(text),
  public.connector_save_day(date, jsonb, timestamptz, text),
  public.connector_notes(text, date, date, text, uuid, integer, text),
  public.connector_add_note(uuid, date, text, text, text[], smallint, timestamptz, text) from public;
-- `anon` too: a call with a personal key has no sign-in. Without a live key
-- it gets a refusal and nothing else.
grant execute on function public.connector_open(text), public.connector_record(text),
  public.connector_save_day(date, jsonb, timestamptz, text),
  public.connector_notes(text, date, date, text, uuid, integer, text),
  public.connector_add_note(uuid, date, text, text, text[], smallint, timestamptz, text) to anon, authenticated;
