-- The limits, as the database's rules rather than the form's.
--
-- The client checks most of these too, where a person meets them, but not
-- every path through it does. The database is the one place every write
-- passes, and the client is replaceable where the database is not: a bad row
-- written by a stale tab, a broken import or a hand-rolled request is a bad
-- row forever.

-- Postgres will not take a subquery inside a check constraint, and `log` is
-- one object holding every box, so the per-box rule has to be a function the
-- constraint can call. Immutable, because the answer depends on nothing but
-- the value passed in.
create or replace function public.log_values_sane(log jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  -- bool_and over no rows is null, and an empty log is a fine log.
  select bool_and(
    jsonb_typeof(v) = 'number' and (v)::numeric >= 0 and (v)::numeric <= 900 * 60
  ) is not false
  from jsonb_each($1) as e (k, v)
$$;

alter table public.activities
  add constraint activities_category_known
    check (category in ('s', 'm', 'f', 'b')),
  -- 900 minutes is fifteen hours, the most a single box's input accepts.
  add constraint activities_min_work_sane check (min_work between 0 and 900),
  add constraint activities_min_off_sane  check (min_off  between 0 and 900);

alter table public.days
  add constraint days_type_known check (day_type in ('reg', 'ek')),
  -- 200 rounds is roughly 25 hours of chanting: past any real day, and still
  -- generous enough never to argue with a festival.
  add constraint days_rounds_sane check (japa_rounds is null or japa_rounds between 0 and 200),
  add constraint days_log_is_object check (jsonb_typeof(log) = 'object'),
  add constraint days_program_is_object check (jsonb_typeof(morning_program) = 'object'),
  add constraint days_legacy_is_object
    check (legacy_scores is null or jsonb_typeof(legacy_scores) = 'object'),
  -- No box may hold more than fifteen hours, and none may hold a negative.
  add constraint days_log_values_sane check (public.log_values_sane(log));

alter table public.settings
  add constraint settings_config_is_object check (jsonb_typeof(config) = 'object');

alter table public.journal_entries
  -- The mood scale the client offers, when it is used at all.
  add constraint journal_mood_sane check (mood is null or mood between 1 and 5),
  -- Long enough for anything anyone writes in a day, short enough that a
  -- runaway paste cannot fill the database.
  add constraint journal_body_bounded check (char_length(body) <= 100000),
  add constraint journal_title_bounded check (char_length(title) <= 300),
  add constraint journal_tags_bounded check (array_length(tags, 1) is null or array_length(tags, 1) <= 50);
