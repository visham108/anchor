-- A day marked by hand once everything for it is in.
--
-- It only says so: nothing is scored by it, and it does not lock the day.
-- Existing rows read as not marked.

alter table public.days add column entered boolean not null default false;
