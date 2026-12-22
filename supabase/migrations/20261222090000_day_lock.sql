-- A day locked by hand, so its record is not changed by mistake.
--
-- Every day before today is locked by the app at the midnight that ends it;
-- this column holds only the lock put on by hand, which is how today is
-- locked. Existing rows read as not locked.

alter table public.days add column locked boolean not null default false;
