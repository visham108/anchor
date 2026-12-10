-- Trigger functions are not API.
--
-- Postgres grants EXECUTE on a new function to PUBLIC, and Supabase exposes
-- everything in the `public` schema over REST. That left `seed_new_user` —
-- which runs as its definer, with the rights to write any row in any of these
-- tables — callable by anyone with the publishable key, as
-- `/rest/v1/rpc/seed_new_user`. It would fail, because a trigger function has
-- no `new` record outside a trigger, but a security-definer function that
-- strangers can reach is not something to leave standing on the strength of
-- how it happens to fail.
--
-- Both of these are called by triggers, which do not go through these grants.

revoke all on function public.seed_new_user()   from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;

-- `log_values_sane` is read by a check constraint, which also ignores grants.
-- It is pure and tells nobody anything, but there is no reason to publish it.
revoke all on function public.log_values_sane(jsonb) from public, anon, authenticated;
