-- Recorded so this folder matches the live database's migration history.
--
-- On the live database the Projects migration first went in with a mistake in
-- the new-user function (it wrote profiles.user_id, a column that does not
-- exist), and this migration put it right. The repository's Projects file was
-- corrected in place, so on a fresh database the function is already right by
-- now and this file has nothing left to do.
select 1;
