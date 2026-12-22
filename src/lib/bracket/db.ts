/**
 * Bracket database operations.
 *
 * The server actions in src/lib/actions/match.ts check who's allowed to do
 * what, then call these functions to do the actual reads/writes. The
 * tournament simulation (src/lib/bracket/simulation.db.test.ts) calls the same
 * functions against a real database, so it exercises exactly what players use.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";
import {
  buildBracket,
  decideResult,
  getAdvancements,
  getDownstreamMatchIds,
  getRetractions,
  type BracketMatch,
  type ResultError,
  type SlotWrite,
} from "./engine";
import { isTournamentLive } from "../tournament-state";

export type Db = SupabaseClient<Database>;

export const RESULT_ERRORS: Record<ResultError, string> = {
  not_found: "Match not found",
  missing_teams: "Both teams must be assigned to complete the match",
  tied: "Scores cannot be tied",
  negative: "Scores must be whole numbers of 0 or more",
  downstream_started: "The next match has already started. Reset that match first.",
};

/** Returns an error message if any match fed by this one has started. */
async function downstreamStarted(db: Db, match: BracketMatch): Promise<string | null> {
  const ids = getDownstreamMatchIds(match);
  if (ids.length === 0) return null;
  const { data, error } = await db.from("matches").select("id, status").in("id", ids);
  if (error) return error.message;
  const started = (data as { id: string; status: string }[] | null)?.some(m => m.status !== "pending");
  return started ? RESULT_ERRORS.downstream_started : null;
}

async function writeSlots(db: Db, writes: SlotWrite[]): Promise<string | null> {
  for (const w of writes) {
    const { error } = await db
      .from("matches")
      .update({ [w.column]: w.teamId } as never)
      .eq("id", w.matchId);
    if (error) return error.message;
  }
  return null;
}

/**
 * Record a final score and move both teams on. If the match is already
 * complete this is a correction (only allowed when `allowCorrection`, i.e. for
 * admins): the old advancements are pulled back first.
 */
export async function recordMatchResult(
  db: Db,
  match: BracketMatch,
  scoreA: number,
  scoreB: number,
  { allowCorrection }: { allowCorrection: boolean },
): Promise<{ error: string } | { winnerId: string; loserId: string }> {
  const isCorrection = match.status === "complete";
  if (isCorrection && !allowCorrection) {
    return { error: "Match has already been completed" };
  }

  const decided = decideResult(match, scoreA, scoreB);
  if ("error" in decided) return { error: RESULT_ERRORS[decided.error] };
  const { winnerId, loserId } = decided;

  if (isCorrection) {
    const blocked = await downstreamStarted(db, match);
    if (blocked) return { error: blocked };
    const retracted = await writeSlots(db, getRetractions(match));
    if (retracted) return { error: retracted };
  }

  // Only one submission can complete a pending match. If two players submit at
  // the same moment, the second update matches zero rows and is rejected.
  let update = db
    .from("matches")
    .update({
      score_a: scoreA,
      score_b: scoreB,
      winner_id: winnerId,
      loser_id: loserId,
      status: "complete",
      completed_at: new Date().toISOString(),
    } as never)
    .eq("id", match.id);
  if (!isCorrection) update = update.neq("status", "complete");
  const { data: updated, error: updateError } = await update.select("id");

  if (updateError) return { error: updateError.message };
  if (!updated || updated.length === 0) return { error: "Match has already been completed" };

  const advanced = await writeSlots(db, getAdvancements(match, winnerId, loserId));
  if (advanced) return { error: advanced };

  return { winnerId, loserId };
}

/**
 * Clear a match's result and pull the advanced teams back out of the next
 * matches. Refused if a next match has already started.
 */
export async function clearMatchResult(db: Db, match: BracketMatch): Promise<{ error: string } | { success: true }> {
  if (match.status === "complete") {
    const blocked = await downstreamStarted(db, match);
    if (blocked) return { error: blocked };
    const retracted = await writeSlots(db, getRetractions(match));
    if (retracted) return { error: retracted };
  }

  const { error } = await db
    .from("matches")
    .update({
      score_a: null,
      score_b: null,
      winner_id: null,
      loser_id: null,
      status: "pending",
      started_at: null,
      started_by: null,
      completed_at: null,
    } as never)
    .eq("id", match.id);

  return error ? { error: error.message } : { success: true };
}

export type SyncResult =
  | { error: string }
  | { success: true; matchCount?: number; notEnoughTeams?: boolean; alreadyExists?: boolean; warning?: string };

/**
 * Build (or rebuild) the bracket from the registered teams — teams with both
 * players. Never touches a bracket once any match has started.
 * - force=false: only rebuild if the set of teams changed, and only while the
 *   tournament isn't live yet (players watch it update as a preview; Start
 *   Tournament locks it).
 * - force=true:  always rebuild (admin "Generate"), unless matches started.
 */
export async function syncBracket(db: Db, { force }: { force: boolean }): Promise<SyncResult> {
  const { data: tournament } = await db.from("tournament").select("id, event_date").single();
  if (!tournament) return { error: "Tournament not found" };
  const { id: tournamentId, event_date: eventDate } = tournament as { id: string; event_date: string | null };

  const { data: existingData, error: existingError } = await db
    .from("matches")
    .select("id, status, team_a_id, team_b_id")
    .eq("tournament_id", tournamentId);
  if (existingError) return { error: existingError.message };
  const existing = (existingData ?? []) as { id: string; status: string; team_a_id: string | null; team_b_id: string | null }[];

  const { data: teamsData, error: teamsError } = await db
    .from("teams")
    .select("id, seed_number, created_at")
    .not("player1_id", "is", null)
    .not("player2_id", "is", null);
  if (teamsError || !teamsData) return { error: "Failed to get teams" };
  const teams = teamsData as { id: string; seed_number: number | null; created_at: string }[];

  const hasStarted = existing.some(m => m.status !== "pending");
  if (existing.length > 0) {
    if (hasStarted) {
      return force
        ? { error: "Matches have already started. Reset the bracket first if you need to start over." }
        : { success: true, alreadyExists: true, warning: "Teams changed but matches have started" };
    }
    if (!force && isTournamentLive(eventDate)) {
      return { success: true, alreadyExists: true, warning: "Tournament is live; bracket is locked" };
    }
    if (!force) {
      const inBracket = new Set(existing.flatMap(m => [m.team_a_id, m.team_b_id]).filter((id): id is string => !!id));
      const current = new Set(teams.map(t => t.id));
      const same = inBracket.size === current.size && [...current].every(id => inBracket.has(id));
      if (same) return { success: true, alreadyExists: true };
    }
  }

  // Clear the old (unstarted) bracket
  if (existing.length > 0) {
    const { error: deleteError } = await db.from("matches").delete().eq("tournament_id", tournamentId);
    if (deleteError) return { error: `Failed to delete matches: ${deleteError.message}` };
  }

  if (teams.length < 2) return { success: true, notEnoughTeams: true };

  // Salt by tournament so each season gets a fresh (but stable) random draw.
  const matchInserts = buildBracket(teams, { seedSalt: tournamentId }).map(m => ({ ...m, tournament_id: tournamentId }));
  const { error: insertError } = await db.from("matches").insert(matchInserts as never[]);
  if (insertError) return { error: `Failed to create matches: ${insertError.message}` };

  return { success: true, matchCount: matchInserts.length };
}
