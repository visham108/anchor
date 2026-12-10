-- What a new account starts with.
--
-- Signing in for the first time has to leave a usable app behind: a profile, a
-- settings row and the twelve boxes. Doing it here rather than in the client
-- means it cannot be skipped by a client that crashes halfway, and it is the
-- same for every way in.
--
-- SECURITY DEFINER because the trigger fires as the auth system, which has no
-- session and so would be refused by the policies above. `search_path` is
-- pinned so nothing on the caller's path can be made to run in its place.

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

  -- The twelve boxes from SPEC §2, in display order, with japa's minimum at
  -- the 16 rounds that also score 100. The client writes its own defaults
  -- over these on first sync; they exist so that a fresh account is never
  -- empty, whatever happens next.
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
    (new.id, 'gym',    'Gym',                   'Strength and conditioning',                                  'b',  45,  45, 12)
  on conflict (user_id, id) do nothing;

  return new;
end;
$$;

create trigger seed_new_user_on_signup
  after insert on auth.users
  for each row execute function public.seed_new_user();
