-- Row-level security.
--
-- The client is untrusted: it holds a publishable key that anyone can read out
-- of the bundle, so the only thing standing between one person's record and
-- another's is this file. Every table is forced on, and every policy says the
-- same thing — you may touch your own rows and no others.
--
-- `(select auth.uid())` rather than a bare `auth.uid()`: wrapped in a select
-- the planner evaluates it once per statement instead of once per row.

alter table public.profiles        enable row level security;
alter table public.settings        enable row level security;
alter table public.activities      enable row level security;
alter table public.days            enable row level security;
alter table public.journal_entries enable row level security;

-- Even the table owner goes through the policies, so a future function that
-- forgets to set a role cannot read across people by accident.
alter table public.profiles        force row level security;
alter table public.settings        force row level security;
alter table public.activities      force row level security;
alter table public.days            force row level security;
alter table public.journal_entries force row level security;

create policy "own profile" on public.profiles
  for all to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "own settings" on public.settings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own activities" on public.activities
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own days" on public.days
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own journal" on public.journal_entries
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Nothing is readable while signed out. Said explicitly rather than left to
-- the absence of a policy, so that removing it has to be deliberate.
revoke all on public.profiles, public.settings, public.activities,
  public.days, public.journal_entries from anon;
