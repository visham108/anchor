-- A fifth category, and the box that needed it.
--
-- Building something of your own had nowhere to go in the original twelve:
-- Professional work is the job, Professional study is input, and Ideation is
-- the thinking about ventures rather than the making of them. Hours spent
-- building landed under whichever of those was least wrong, and then could
-- not be seen separately from the job.
--
-- Two changes, in this order: widen the constraint before anything can write
-- a row that needs it, then reseed a new account with the new box, so a fresh
-- account has it from the first screen rather than on first sync.

alter table public.activities
  drop constraint activities_category_known;

alter table public.activities
  add constraint activities_category_known
    check (category in ('s', 'm', 'f', 'b', 'p'));

-- The whole function again, because Postgres replaces a body outright. It is
-- the text of 20261208120200_new_user.sql with one row added; if you change
-- one, read the other.
create or replace function public.seed_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')
  )
  on conflict (id) do nothing;

  insert into public.settings (user_id, config) values (new.id, '{}'::jsonb)
  on conflict (user_id) do nothing;

  -- The boxes in display order, with japa's minimum at the 16 rounds that
  -- also score 100. The client writes its own defaults over these on first
  -- sync; they exist so that a fresh account is never empty, whatever
  -- happens next.
  insert into public.activities (user_id, id, name, description, category, min_work, min_off, position)
  values
    (new.id, 'japa',   'Japa',                  '16 rounds · 2h',                                             's', 120, 120,  1),
    (new.id, 'hear',   'Hearing',               'Lectures, kīrtana, kathā',                                   's',  30,  60,  2),
    (new.id, 'read',   'Reading',               'Śrīla Prabhupāda’s books',                                   's',  30,  60,  3),
    (new.id, 'shloka', 'Śloka recitation',      'Preferably with the children',                               's',  20,  20,  4),
    (new.id, 'study',  'Professional study',    'Deep study, phone away',                                     'm', 120, 120,  5),
    (new.id, 'pod',    'Podcasts and webinars', 'Professional podcasts, webinars, video lessons, articles',    'm',  30,  30,  6),
    (new.id, 'work',   'Professional work',     'Focused work',                                               'm', 120,  30,  7),
    (new.id, 'seva',   'Seva',                  'Serving Guru Mahārāja, Śrīla Prabhupāda and the mission',     's',  30,  60,  8),
    (new.id, 'idea',   'Ideation',              'Thought leadership: ideas for the movement, ventures and business', 'm', 30, 30, 9),
    (new.id, 'teach',  'Teaching children',     'Lessons, stories, one-to-one time',                          'f',  30,  30, 10),
    (new.id, 'arati',  'Ārati and kīrtana',     'Preferably with the children',                               's',  15,  15, 11),
    (new.id, 'gym',    'Gym',                   'Strength and conditioning',                                  'b',  45,  45, 12),
    (new.id, 'proj',   'Project work',          'Building your own: apps, writing, ventures',                 'p',  30,  30, 13)
  on conflict (user_id, id) do nothing;

  return new;
end;
$$;

-- `create or replace` keeps the grants, which the lockdown migration took
-- away. Said again so that a reader of this file alone is not left guessing.
revoke execute on function public.seed_new_user() from public, anon, authenticated;
