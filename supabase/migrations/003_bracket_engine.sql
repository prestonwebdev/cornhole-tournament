-- Bracket engine fixes for the 2026 tournament.
-- Run this in the Supabase SQL editor. Safe to run more than once.
--
-- This also brings the matches table in line with what the app actually uses
-- (001_create_tables.sql still describes the old double-elimination schema).

-- 1. Columns the app relies on (previously in add_match_status_columns.sql).
ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS is_finals BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS started_by UUID REFERENCES public.profiles(id);

-- 2. Explicit routing: which slot (team_a / team_b) the winner and loser go to.
--    Previously this was guessed from position_in_round, which put teams in
--    the wrong slot and overwrote teams that were already there.
ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS next_winner_slot TEXT,
  ADD COLUMN IF NOT EXISTS next_loser_slot TEXT;

ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_next_winner_slot_check;
ALTER TABLE public.matches ADD CONSTRAINT matches_next_winner_slot_check
  CHECK (next_winner_slot IS NULL OR next_winner_slot IN ('a', 'b'));
ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_next_loser_slot_check;
ALTER TABLE public.matches ADD CONSTRAINT matches_next_loser_slot_check
  CHECK (next_loser_slot IS NULL OR next_loser_slot IN ('a', 'b'));

ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_status_check;
ALTER TABLE public.matches ADD CONSTRAINT matches_status_check
  CHECK (status IN ('pending', 'in_progress', 'complete'));

-- 3. Bracket types are championship ("winners") and consolation.
--    Note: last year's matches have no slot routing. Use "Reset Bracket" then
--    "Generate Bracket" in the admin menu before the 2026 event.
ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_bracket_type_check;
ALTER TABLE public.matches ADD CONSTRAINT matches_bracket_type_check
  CHECK (bracket_type IN ('winners', 'consolation'));

-- 4. One match per slot in the bracket — prevents duplicate brackets.
-- (Postgres truncates auto-generated names to 63 characters.)
ALTER TABLE public.matches
  DROP CONSTRAINT IF EXISTS matches_tournament_id_bracket_type_round_number_position_in_key;
ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_bracket_position_unique;
ALTER TABLE public.matches ADD CONSTRAINT matches_bracket_position_unique
  UNIQUE (tournament_id, bracket_type, round_number, position_in_round);

CREATE INDEX IF NOT EXISTS idx_matches_status ON public.matches(status);
CREATE INDEX IF NOT EXISTS idx_matches_team_a ON public.matches(team_a_id);
CREATE INDEX IF NOT EXISTS idx_matches_team_b ON public.matches(team_b_id);
