-- Switch sign-in from Supabase Auth to Clerk.
-- Run in the Supabase SQL editor BEFORE deploying the Clerk version of the app.
-- Safe to run more than once.
--
-- After this:
--   * Clerk owns accounts and sign-in.
--   * profiles is a normal table: one row per Clerk user (clerk_user_id),
--     created automatically the first time they sign in.
--   * profiles.id stays a UUID, so teams/matches foreign keys are unchanged.
--   * The app reads/writes only from the server with the service role key and
--     checks permissions in code. The public anon key can no longer read any
--     table (previously anyone with it could read every player's email).

-- 1. profiles no longer mirrors auth.users
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;
ALTER TABLE public.profiles ALTER COLUMN id SET DEFAULT gen_random_uuid();

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS clerk_user_id TEXT;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_clerk_user_id_key;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_clerk_user_id_key UNIQUE (clerk_user_id);

-- 2. Stop creating profiles from Supabase Auth sign-ups
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user();

-- 3. Lock tables to the server: remove every policy, keep RLS on.
--    With RLS enabled and no policies, anon/authenticated roles get nothing;
--    the service role (server only) bypasses RLS.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT policyname, tablename FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('profiles', 'tournament', 'teams', 'matches')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
