-- A daily look back for days not marked as entered.
--
-- Once a day, at the hour you chose, the database counts the past days that
-- are not marked and, if there are any, sends one notification to the devices
-- you turned it on for. Nothing is sent when every day is marked.
--
-- How it goes out without a master key: the database writes a one-time ticket
-- and hands it to the `remind` function, which trades it for the messages to
-- send. A ticket is good for five minutes and one reading, so calling the
-- function without one does nothing.
--
-- Each account has its own signing key for its own notifications, made on its
-- own device. Nothing is shared between accounts.

create extension if not exists pg_net;
create extension if not exists pg_cron;

create table public.reminders (
  user_id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  enabled       boolean not null default true,
  -- The hour of the day it is sent, by the clock where you were when you chose it.
  hour          smallint not null default 9 check (hour between 0 and 23),
  timezone      text not null default 'Asia/Kolkata' check (length(timezone) <= 64),
  vapid_public  text not null check (vapid_public ~ '^[A-Za-z0-9_-]{87}$'),
  vapid_private text not null check (vapid_private ~ '^[A-Za-z0-9_-]{43}$'),
  last_sent     date,
  last_test     timestamptz
);

create table public.push_devices (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Only the browsers' own notification services: this is an address the
  -- `remind` function calls, so it must not be a way to call anything else.
  endpoint   text not null check (
    length(endpoint) <= 1000
    and endpoint ~ '^https://(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/'
  ),
  p256dh     text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth       text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);

alter table public.reminders    enable row level security;
alter table public.reminders    force row level security;
alter table public.push_devices enable row level security;
alter table public.push_devices force row level security;

create policy "own reminders" on public.reminders
  for all to authenticated
  using ((select auth.uid()) = user_id and (select auth.jwt()) ->> 'client_id' is null)
  with check ((select auth.uid()) = user_id and (select auth.jwt()) ->> 'client_id' is null);
create policy "own push devices" on public.push_devices
  for all to authenticated
  using ((select auth.uid()) = user_id and (select auth.jwt()) ->> 'client_id' is null)
  with check ((select auth.uid()) = user_id and (select auth.jwt()) ->> 'client_id' is null);

revoke all on public.reminders, public.push_devices from public, anon, authenticated;
-- The private half of the key goes in and is never read back out.
grant select (user_id, enabled, hour, timezone, vapid_public, last_sent), insert, delete on public.reminders to authenticated;
grant update (enabled, hour, timezone) on public.reminders to authenticated;
grant select, insert, update, delete on public.push_devices to authenticated;

-- A timezone the database does not know would stop the sweep for everyone.
create function private.known_timezone() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    new.timezone := 'Asia/Kolkata';
  end if;
  return new;
end;
$$;
create trigger known_timezone before insert or update of timezone on public.reminders
  for each row execute function private.known_timezone();

-- Past days not marked as entered, from the first day ever marked: someone
-- who has never used the mark is not chased for the days before they did.
-- The same rule as `unmarkedDays` in src/lib/entered.ts.
create function private.unmarked_days(p_user uuid, p_today date) returns setof date
language sql stable set search_path = '' as $$
  select g::date
  from generate_series(
    (select min(d.date) from public.days d where d.user_id = p_user and d.entered),
    p_today - 1, interval '1 day') g
  where not exists (
    select 1 from public.days d where d.user_id = p_user and d.date = g::date and d.entered)
$$;

create table private.remind_tickets (
  id         uuid primary key default gen_random_uuid(),
  -- Null for the daily sweep; an account for a test it asked for itself.
  user_id    uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  claimed    boolean not null default false
);

create function private.remind_send(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare ticket uuid;
begin
  delete from private.remind_tickets where created_at < now() - interval '1 hour';
  insert into private.remind_tickets (user_id) values (p_user) returning id into ticket;
  perform net.http_post(
    url := 'https://zowttsbqgvbgfhzydwjd.supabase.co/functions/v1/remind',
    body := jsonb_build_object('ticket', ticket),
    headers := '{"Content-Type": "application/json"}'::jsonb);
end;
$$;

-- Who is due: their hour has come, nothing went out today, there is a device
-- to tell and a day to tell of.
create function private.reminders_due() returns table (user_id uuid, today date)
language sql stable set search_path = '' as $$
  select r.user_id, (now() at time zone r.timezone)::date
  from public.reminders r
  where r.enabled
    and extract(hour from now() at time zone r.timezone) >= r.hour
    and (r.last_sent is null or r.last_sent < (now() at time zone r.timezone)::date)
    and exists (select 1 from public.push_devices p where p.user_id = r.user_id)
    and exists (select 1 from private.unmarked_days(r.user_id, (now() at time zone r.timezone)::date))
$$;

create function private.remind_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.reminders_due()) then
    perform private.remind_send(null);
  end if;
end;
$$;

-- For the `remind` function: trades a ticket for what to send, once.
create function public.reminders_claim(p_ticket uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t private.remind_tickets;
  out jsonb;
begin
  update private.remind_tickets set claimed = true
  where id = p_ticket and not claimed and created_at > now() - interval '5 minutes'
  returning * into t;
  if t.id is null then
    raise exception 'no such ticket' using errcode = 'PT403';
  end if;

  with due as materialized (
    select d.user_id, d.today from private.reminders_due() d where t.user_id is null
    union all
    select r.user_id, (now() at time zone r.timezone)::date from public.reminders r where r.user_id = t.user_id
  ), sent as (
    update public.reminders r set last_sent = due.today
    from due where r.user_id = due.user_id and t.user_id is null
    returning r.user_id
  )
  select jsonb_agg(jsonb_build_object(
    'days', coalesce((select jsonb_agg(u order by u) from private.unmarked_days(due.user_id, due.today) u), '[]'),
    'test', t.user_id is not null,
    'vapid_public', r.vapid_public, 'vapid_private', r.vapid_private,
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)), '[]')
                from public.push_devices p where p.user_id = due.user_id)))
  into out
  from due join public.reminders r on r.user_id = due.user_id;
  return coalesce(out, '[]');
end;
$$;

-- For the `remind` function: devices whose browser said they are gone.
create function public.reminders_gone(p_ticket uuid, p_endpoints text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.remind_tickets where id = p_ticket and claimed and created_at > now() - interval '5 minutes') then
    raise exception 'no such ticket' using errcode = 'PT403';
  end if;
  delete from public.push_devices where endpoint = any (p_endpoints);
end;
$$;

-- "Send a test", from Settings: to your own devices, at most once a minute.
create function public.reminder_test() returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or auth.jwt() ->> 'client_id' is not null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  update public.reminders set last_test = now()
  where user_id = uid and (last_test is null or last_test < now() - interval '1 minute');
  if not found then return false; end if;
  perform private.remind_send(uid);
  return true;
end;
$$;

revoke all on private.remind_tickets from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
revoke all on function public.reminders_claim(uuid), public.reminders_gone(uuid, text[]), public.reminder_test() from public, anon, authenticated;
grant execute on function public.reminders_claim(uuid), public.reminders_gone(uuid, text[]) to anon;
grant execute on function public.reminder_test() to authenticated;

-- Every quarter of an hour, so a chosen hour is kept in any timezone. It costs
-- one small query; the function is called only when somebody is due.
select cron.schedule('anchor-reminders', '*/15 * * * *', 'select private.remind_tick()');
-- And once a day, what apps changed more than 30 days ago is forgotten.
select cron.schedule('anchor-forget-changes', '20 21 * * *', 'select private.forget_old_changes()');

-- The reminder's hour, and whether it is sent, for an app allowed to change
-- settings; with neither given it only says how they stand. Which devices are
-- told is chosen on each device, so that is not here.
create function public.connector_reminder(p_enabled boolean default null, p_hour smallint default null, p_key text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.connected_apps := private.connection(p_key, case when p_enabled is null and p_hour is null then 'figures' else 'set' end);
begin
  update public.reminders set enabled = coalesce(p_enabled, enabled), hour = coalesce(p_hour, hour)
  where user_id = c.user_id and (p_enabled is not null or p_hour is not null);
  return (
    select jsonb_build_object('enabled', r.enabled, 'hour', r.hour,
      'devices', (select count(*) from public.push_devices p where p.user_id = c.user_id))
    from public.reminders r where r.user_id = c.user_id);
end;
$$;
revoke all on function public.connector_reminder(boolean, smallint, text) from public;
grant execute on function public.connector_reminder(boolean, smallint, text) to anon, authenticated;
