-- Search over the journal.
--
-- The client already searches the whole journal in memory, which is instant
-- and works offline, and that stays the way search is used. This index is for
-- the day the journal outgrows "load it all": the column is generated, so it
-- is always true of the row, and nothing has to remember to update it.

alter table public.journal_entries
  add column search tsvector
  generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(body, '')), 'B')
  ) stored;

create index journal_search_idx on public.journal_entries using gin (search);
create index journal_tags_idx   on public.journal_entries using gin (tags);

-- Keeps `updated_at` honest no matter who writes the row: a client that
-- forgets to set it, an import, or a hand-written statement.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger touch_settings   before update on public.settings        for each row execute function public.touch_updated_at();
create trigger touch_activities before update on public.activities      for each row execute function public.touch_updated_at();
create trigger touch_days       before update on public.days            for each row execute function public.touch_updated_at();
create trigger touch_journal    before update on public.journal_entries for each row execute function public.touch_updated_at();
