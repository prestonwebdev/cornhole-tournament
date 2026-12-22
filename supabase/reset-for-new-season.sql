-- Start a new season with a clean slate.
-- Removes last season's teams, matches and pre-Clerk player profiles.
-- Accounts created with Clerk (profiles.clerk_user_id set) are kept, but
-- taken off any team. Run in the Supabase SQL editor after 004_clerk_auth.sql.
--
-- ⚠️  This permanently deletes last season's data. Export it first if you want
--     to keep it (Table Editor → each table → Export to CSV).

BEGIN;

DELETE FROM public.matches;
UPDATE public.profiles SET team_id = NULL;
DELETE FROM public.teams;
DELETE FROM public.profiles WHERE clerk_user_id IS NULL;

UPDATE public.tournament
SET registration_status = 'open',
    bracket_status = 'none',
    is_locked = false,
    event_date = NULL;

COMMIT;

-- Old Supabase Auth accounts are no longer used. Optionally remove them in
-- Authentication → Users, or with:
--   DELETE FROM auth.users;

-- After you sign up in the app, make yourself an admin:
--   UPDATE public.profiles SET is_admin = true WHERE email = 'you@example.com';
