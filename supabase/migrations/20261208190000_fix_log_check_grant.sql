-- Give back EXECUTE on the function a check constraint calls.
--
-- The previous migration revoked EXECUTE on every function in this schema,
-- on the reasoning that none of them is API. That was right for the two
-- trigger functions and wrong for this one: a check constraint is evaluated
-- as the writing role, and it needs the privilege. Revoking it meant every
-- insert or update of a day by a signed-in person failed with
--
--     permission denied for function log_values_sane
--
-- which is the whole app, for everyone. Found by actually writing a row as
-- `authenticated` rather than reading the policy and believing it.
--
-- Publishing it costs nothing: it takes a value and returns whether that
-- value is in range. It reads no table and can tell a caller nothing it did
-- not already know.

grant execute on function public.log_values_sane(jsonb) to authenticated, anon;
