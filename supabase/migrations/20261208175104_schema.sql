-- Anchor's tables.
--
-- One person's record, shaped exactly like the types the client already uses
-- (src/lib/types.ts), so nothing has to be translated on the way in or out.
-- Row-level security arrives in the next migration; nothing here is readable
-- until it does, because the tables are created without any policy at all.

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  -- The only thing here that is not configuration. Everything a person can
  -- change — devotee type, timezone, calendar place, thresholds — lives in
  -- settings.config, which the client reads and writes as one object. Keeping
  -- a second copy of those columns here would only let the two disagree.
  display_name text not null default '',
  created_at  timestamptz not null default now()
);

create table public.settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  config     jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- A table, not a constant, so boxes can be renamed, recategorised, reordered
-- and switched off without a migration. `id` is the client's own short key
-- ('japa', 'hear', …), which is also the key inside days.log.
create table public.activities (
  user_id     uuid not null references auth.users (id) on delete cascade,
  id          text not null,
  name        text not null,
  description text not null default '',
  category    text not null,
  min_work    integer not null default 0,
  min_off     integer not null default 0,
  position    integer not null default 0,
  enabled     boolean not null default true,
  updated_at  timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.days (
  user_id         uuid not null references auth.users (id) on delete cascade,
  date            date not null,
  day_type        text not null default 'reg',
  -- Tri-state on purpose: null means "use the weekday default", which is not
  -- the same as a day explicitly marked as a work day.
  is_off          boolean,
  gym_off         boolean not null default false,
  -- Seconds per activity id. Held as one object because the whole history is
  -- small enough to keep in memory, which is what keeps the insight code
  -- simple; a row per entry would buy nothing and cost a join everywhere.
  log             jsonb not null default '{}'::jsonb,
  wake_at         time,
  sleep_at        time,
  japa_rounds     integer,
  -- { mangala | japaSession | guruPuja | bhagavatam: false | true | 'HH:MM' }
  morning_program jsonb not null default '{}'::jsonb,
  blooped         boolean not null default false,
  bloop_note      text not null default '',
  -- What the old Sādhana app scored, kept for reference. Anchor never reads
  -- it for a number it shows; it recomputes from the raw inputs.
  legacy_scores   jsonb,
  updated_at      timestamptz not null default now(),
  primary key (user_id, date)
);

create index days_user_date_desc on public.days (user_id, date desc);

create table public.journal_entries (
  id         uuid primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  at         timestamptz not null,
  -- The local day the entry belongs to, which is not derivable from `at`
  -- without the person's timezone, and must not shift when they travel.
  date       date not null,
  title      text not null default '',
  body       text not null default '',
  tags       text[] not null default '{}',
  mood       smallint,
  pinned     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index journal_user_date_desc on public.journal_entries (user_id, date desc);
