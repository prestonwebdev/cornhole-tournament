"use server";

import { createDb } from "@/lib/supabase/server";
import { getAuthUser } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { getPlacements, isBracketComplete } from "@/lib/bracket/engine";
import { clearMatchResult, recordMatchResult, syncBracket } from "@/lib/bracket/db";

// Types for match with teams
export type TeamInfo = {
  id: string;
  name: string;
  player1_id: string | null;
  player2_id: string | null;
  player1_name?: string | null;
  player2_name?: string | null;
};

export type MatchWithTeams = {
  id: string;
  tournament_id: string;
  bracket_type: "winners" | "consolation";
  round_number: number;
  match_number: number;
  position_in_round: number;
  team_a_id: string | null;
  team_b_id: string | null;
  score_a: number | null;
  score_b: number | null;
  winner_id: string | null;
  loser_id: string | null;
  next_winner_match_id: string | null;
  next_loser_match_id: string | null;
  next_winner_slot: "a" | "b" | null;
  next_loser_slot: "a" | "b" | null;
  is_finals: boolean;
  status: "pending" | "in_progress" | "complete";
  started_at: string | null;
  completed_at: string | null;
  started_by: string | null;
  created_at: string;
  updated_at: string;
  team_a: TeamInfo | null;
  team_b: TeamInfo | null;
  winner: TeamInfo | null;
};

export type TournamentStatus = {
  status: "registration" | "in_progress" | "complete";
  userPlacement: 1 | 2 | 3 | 4 | null;
  isEliminated: boolean;
  teamId: string | null;
  eventDate: string | null;
};

/**
 * Get a match by ID with team details
 */
export async function getMatchById(matchId: string): Promise<MatchWithTeams | null> {
  if (!(await canViewBracket())) return null;
  return fetchMatch(matchId);
}

/**
 * Whether the signed-in user may see bracket data: admins always, everyone
 * else once the bracket is published. (This used to be a database RLS policy;
 * the server now reads with the service role, so it's enforced here.)
 */
async function canViewBracket(): Promise<boolean> {
  const user = await getAuthUser();
  if (!user) return false;
  if (user.is_admin) return true;
  const { data } = await createDb().from("tournament").select("bracket_status").single();
  return (data as { bracket_status: string } | null)?.bracket_status === "published";
}

/** Load a match without visibility checks — callers must check permissions. */
async function fetchMatch(matchId: string): Promise<MatchWithTeams | null> {
  const supabase = createDb();

  const { data: match, error } = await supabase
    .from("matches")
    .select(`
      *,
      team_a:teams!matches_team_a_id_fkey(id, name, player1_id, player2_id),
      team_b:teams!matches_team_b_id_fkey(id, name, player1_id, player2_id),
      winner:teams!matches_winner_id_fkey(id, name, player1_id, player2_id)
    `)
    .eq("id", matchId)
    .single();

  if (error || !match) {
    return null;
  }

  return match as unknown as MatchWithTeams;
}

/**
 * Get all matches for the current user's team
 */
export async function getUserMatches(): Promise<MatchWithTeams[]> {
  const supabase = createDb();
  const user = await getAuthUser();

  if (!user || !(await canViewBracket())) return [];

  // Get user's team
  const { data: profile } = await supabase
    .from("profiles")
    .select("team_id")
    .eq("id", user.id)
    .single();

  const profileData = profile as { team_id: string | null } | null;
  if (!profileData?.team_id) return [];

  const teamId = profileData.team_id;

  // Get all matches where user's team is involved
  const { data: matches, error } = await supabase
    .from("matches")
    .select(`
      *,
      team_a:teams!matches_team_a_id_fkey(id, name, player1_id, player2_id),
      team_b:teams!matches_team_b_id_fkey(id, name, player1_id, player2_id),
      winner:teams!matches_winner_id_fkey(id, name, player1_id, player2_id)
    `)
    .or(`team_a_id.eq.${teamId},team_b_id.eq.${teamId}`)
    .order("round_number", { ascending: true })
    .order("match_number", { ascending: true });

  if (error || !matches) {
    return [];
  }

  return matches as unknown as MatchWithTeams[];
}

/**
 * Get user's next match (pending or in_progress)
 * Includes player names for display
 */
export async function getUserNextMatch(): Promise<MatchWithTeams | null> {
  const supabase = createDb();
  const user = await getAuthUser();

  if (!user || !(await canViewBracket())) return null;

  // Get user's team
  const { data: profile } = await supabase
    .from("profiles")
    .select("team_id")
    .eq("id", user.id)
    .single();

  const profileData = profile as { team_id: string | null } | null;
  if (!profileData?.team_id) return null;

  const teamId = profileData.team_id;

  // Get next pending or in_progress match with player names
  const { data: match, error } = await supabase
    .from("matches")
    .select(`
      *,
      team_a:teams!matches_team_a_id_fkey(
        id,
        name,
        player1_id,
        player2_id,
        player1:profiles!teams_player1_id_fkey(display_name),
        player2:profiles!teams_player2_id_fkey(display_name)
      ),
      team_b:teams!matches_team_b_id_fkey(
        id,
        name,
        player1_id,
        player2_id,
        player1:profiles!teams_player1_id_fkey(display_name),
        player2:profiles!teams_player2_id_fkey(display_name)
      ),
      winner:teams!matches_winner_id_fkey(id, name, player1_id, player2_id)
    `)
    .or(`team_a_id.eq.${teamId},team_b_id.eq.${teamId}`)
    .in("status", ["pending", "in_progress"])
    .order("bracket_type", { ascending: false }) // winners first
    .order("round_number", { ascending: true })
    .limit(1)
    .single();

  if (error || !match) {
    return null;
  }

  // Cast match to proper type for transformation
  const matchData = match as {
    team_a: { id: string; name: string; player1_id: string | null; player2_id: string | null; player1?: { display_name: string | null }; player2?: { display_name: string | null } } | null;
    team_b: { id: string; name: string; player1_id: string | null; player2_id: string | null; player1?: { display_name: string | null }; player2?: { display_name: string | null } } | null;
    [key: string]: unknown;
  };

  // Transform to flatten player names
  const transformedMatch = {
    ...matchData,
    team_a: matchData.team_a ? {
      id: matchData.team_a.id,
      name: matchData.team_a.name,
      player1_id: matchData.team_a.player1_id,
      player2_id: matchData.team_a.player2_id,
      player1_name: matchData.team_a.player1?.display_name || null,
      player2_name: matchData.team_a.player2?.display_name || null,
    } : null,
    team_b: matchData.team_b ? {
      id: matchData.team_b.id,
      name: matchData.team_b.name,
      player1_id: matchData.team_b.player1_id,
      player2_id: matchData.team_b.player2_id,
      player1_name: matchData.team_b.player1?.display_name || null,
      player2_name: matchData.team_b.player2?.display_name || null,
    } : null,
  };

  return transformedMatch as unknown as MatchWithTeams;
}

/**
 * Get win/loss record for a team
 */
export async function getTeamRecord(teamId: string): Promise<{ wins: number; losses: number }> {
  if (!(await canViewBracket())) return { wins: 0, losses: 0 };
  const supabase = createDb();

  // Count wins (matches where this team is the winner)
  const { count: wins } = await supabase
    .from("matches")
    .select("*", { count: "exact", head: true })
    .eq("winner_id", teamId)
    .eq("status", "complete");

  // Count losses (matches where this team is the loser)
  const { count: losses } = await supabase
    .from("matches")
    .select("*", { count: "exact", head: true })
    .eq("loser_id", teamId)
    .eq("status", "complete");

  return {
    wins: wins || 0,
    losses: losses || 0,
  };
}

/**
 * Get records for both teams in a match, keyed by user's perspective
 */
export async function getMatchRecords(
  matchWithTeams: MatchWithTeams,
  userTeamId: string
): Promise<{
  userRecord: { wins: number; losses: number } | null;
  opponentRecord: { wins: number; losses: number } | null;
}> {
  if (!matchWithTeams.team_a_id || !matchWithTeams.team_b_id) {
    return { userRecord: null, opponentRecord: null };
  }

  const [recordA, recordB] = await Promise.all([
    getTeamRecord(matchWithTeams.team_a_id),
    getTeamRecord(matchWithTeams.team_b_id),
  ]);

  // Determine which team is the user's
  const isUserTeamA = matchWithTeams.team_a_id === userTeamId;

  return {
    userRecord: isUserTeamA ? recordA : recordB,
    opponentRecord: isUserTeamA ? recordB : recordA,
  };
}

/**
 * Start a match (any player in the match or admin can start it)
 */
export async function startMatch(matchId: string) {
  const supabase = createDb();
  const user = await getAuthUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  // Get user profile including admin status
  const { data: profile } = await supabase
    .from("profiles")
    .select("team_id, is_admin")
    .eq("id", user.id)
    .single();

  const profileData = profile as { team_id: string | null; is_admin: boolean } | null;
  const isAdmin = profileData?.is_admin ?? false;
  const userTeamId = profileData?.team_id;

  // Get the match
  const match = await fetchMatch(matchId);
  if (!match || !(await canViewBracket())) {
    return { error: "Match not found" };
  }

  // Check match can be started
  if (match.status !== "pending") {
    return { error: "Match has already been started" };
  }

  if (!match.team_a_id || !match.team_b_id) {
    return { error: "Both teams must be assigned to start the match" };
  }

  // Verify user is on one of the teams OR is admin
  if (!isAdmin && userTeamId !== match.team_a_id && userTeamId !== match.team_b_id) {
    return { error: "You must be on one of the teams to start this match" };
  }

  // Use service client for updates (bypasses RLS after we've validated permissions)
  const serviceClient = createDb();

  // Start the match
  const { error } = await serviceClient
    .from("matches")
    .update({
      status: "in_progress",
      started_at: new Date().toISOString(),
      started_by: user.id,
    } as never)
    .eq("id", matchId);

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/bracket");
  revalidatePath("/dashboard");

  return { success: true };
}

/**
 * Complete a match with scores (or correct a completed match, admins only).
 * Advances the winner and drops the loser using the routing stored on the match.
 */
export async function completeMatch(matchId: string, scoreA: number, scoreB: number) {
  const supabase = createDb();
  const user = await getAuthUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("team_id, is_admin")
    .eq("id", user.id)
    .single();

  const profileData = profile as { team_id: string | null; is_admin: boolean } | null;
  const isAdmin = profileData?.is_admin ?? false;
  const userTeamId = profileData?.team_id;

  const match = await fetchMatch(matchId);
  if (!match || !(await canViewBracket())) {
    return { error: "Match not found" };
  }

  const isCorrection = match.status === "complete";
  if (isCorrection && !isAdmin) {
    return { error: "Match has already been completed" };
  }

  if (!isAdmin && userTeamId !== match.team_a_id && userTeamId !== match.team_b_id) {
    return { error: "You must be on one of the teams to complete this match" };
  }

  const result = await recordMatchResult(supabase, match, scoreA, scoreB, { allowCorrection: isAdmin });
  if ("error" in result) return { error: result.error };
  const { winnerId, loserId } = result;

  revalidatePath("/bracket");
  revalidatePath("/dashboard");

  return { success: true, winnerId, loserId };
}

/**
 * Reset a match score (admin only).
 * Clears the result and pulls the advanced teams back out of the next matches.
 * Refused if a next match has already started — reset that one first.
 */
export async function resetMatchScore(matchId: string) {
  const supabase = createDb();
  const user = await getAuthUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();

  const profileData = profile as { is_admin: boolean } | null;
  if (!profileData?.is_admin) {
    return { error: "Only admins can reset match scores" };
  }

  const match = await fetchMatch(matchId);
  if (!match) {
    return { error: "Match not found" };
  }

  const cleared = await clearMatchResult(supabase, match);
  if ("error" in cleared) return { error: cleared.error };

  revalidatePath("/bracket");
  revalidatePath("/dashboard");

  return { success: true };
}

/**
 * Get all bracket matches
 */
export async function getAllBracketMatches(): Promise<MatchWithTeams[]> {
  if (!(await canViewBracket())) return [];
  const supabase = createDb();

  const { data: tournament } = await supabase.from("tournament").select("id").single();
  if (!tournament) return [];

  const { data: matches, error } = await supabase
    .from("matches")
    .select(`
      *,
      team_a:teams!matches_team_a_id_fkey(id, name, player1_id, player2_id),
      team_b:teams!matches_team_b_id_fkey(id, name, player1_id, player2_id),
      winner:teams!matches_winner_id_fkey(id, name, player1_id, player2_id)
    `)
    .eq("tournament_id", (tournament as { id: string }).id)
    .order("bracket_type", { ascending: false })
    .order("round_number", { ascending: true })
    .order("match_number", { ascending: true });

  if (error || !matches) {
    return [];
  }

  return matches as unknown as MatchWithTeams[];
}


/**
 * Keep the bracket in sync with the registered teams before play begins.
 *
 * Called after team changes (create/join/leave) — NOT on page render, where
 * concurrent page loads could race each other into duplicate brackets.
 * Once any match has started the bracket is never rebuilt automatically.
 */
export async function ensureBracketGenerated() {
  // Exported server actions are callable from the browser — require a user.
  const supabase = createDb();
  const user = await getAuthUser();
  if (!user) return { error: "Not authenticated" };
  return syncBracket(createDb(), { force: false });
}

/**
 * Generate (or regenerate) the bracket from the current teams. Admin only.
 * Refused once any match has started — use Reset Bracket first if you really
 * need to start over.
 */
export async function generateBracket() {
  const supabase = createDb();
  const user = await getAuthUser();
  if (!user) return { error: "Not authenticated" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();
  if (!(profile as { is_admin: boolean } | null)?.is_admin) {
    return { error: "Only admins can generate the bracket" };
  }

  const result = await syncBracket(createDb(), { force: true });
  if ("error" in result) return result;

  revalidatePath("/bracket");
  revalidatePath("/dashboard");
  revalidatePath("/menu");
  return result;
}


/**
 * Toggle bracket visibility for non-admins
 * Admins can always see the bracket, this controls whether others can
 */
export async function toggleBracketVisibility() {
  const supabase = createDb();
  const user = await getAuthUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  // Check if user is admin
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();

  const profileData = profile as { is_admin: boolean } | null;
  if (!profileData?.is_admin) {
    return { error: "Only admins can change bracket visibility" };
  }

  // Get tournament
  const { data: tournament } = await supabase
    .from("tournament")
    .select("id, bracket_status")
    .single();

  if (!tournament) {
    return { error: "Tournament not found" };
  }

  const tournamentData = tournament as { id: string; bracket_status: string };

  // Toggle between published and draft
  const newStatus = tournamentData.bracket_status === "published" ? "draft" : "published";

  // Make sure the bracket reflects the current teams before anyone sees it
  if (newStatus === "published") {
    const synced = await syncBracket(createDb(), { force: false });
    if ("error" in synced) return synced;
  }

  const { error: updateError } = await supabase
    .from("tournament")
    .update({ bracket_status: newStatus } as never)
    .eq("id", tournamentData.id);

  if (updateError) {
    return { error: updateError.message };
  }

  revalidatePath("/bracket");
  revalidatePath("/dashboard");

  return { success: true, newStatus };
}

/**
 * Reset bracket - deletes all match records (admin only, for testing)
 */
export async function resetBracket() {
  const supabase = createDb();
  const user = await getAuthUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  // Check if user is admin
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();

  const profileData = profile as { is_admin: boolean } | null;
  if (!profileData?.is_admin) {
    return { error: "Only admins can reset the bracket" };
  }

  // Get tournament
  const { data: tournament } = await supabase
    .from("tournament")
    .select("id")
    .single();

  if (!tournament) {
    return { error: "Tournament not found" };
  }

  const tournamentData = tournament as { id: string };

  // Delete all matches
  const { error: deleteError } = await supabase
    .from("matches")
    .delete()
    .eq("tournament_id", tournamentData.id);

  if (deleteError) {
    return { error: deleteError.message };
  }

  // Reset tournament bracket status
  const { error: updateError } = await supabase
    .from("tournament")
    .update({ bracket_status: "none" } as never)
    .eq("id", tournamentData.id);

  if (updateError) {
    return { error: updateError.message };
  }

  revalidatePath("/bracket");
  revalidatePath("/dashboard");
  revalidatePath("/admin");

  return { success: true };
}

/**
 * Start the tournament (admin only)
 * Sets event_date to the specified time or now
 */
export async function startTournament(scheduledDate?: string) {
  const supabase = createDb();
  const user = await getAuthUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  // Check if user is admin
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();

  const profileData = profile as { is_admin: boolean } | null;
  if (!profileData?.is_admin) {
    return { error: "Only admins can start the tournament" };
  }

  // Set event_date to scheduled time or now
  const eventDate = scheduledDate || new Date().toISOString();

  const { error: updateError } = await supabase
    .from("tournament")
    .update({
      event_date: eventDate,
    } as never)
    .not("id", "is", null); // Update all rows (should be just one)

  if (updateError) {
    return { error: updateError.message };
  }

  revalidatePath("/bracket");
  revalidatePath("/dashboard");
  revalidatePath("/menu");

  return { success: true, eventDate };
}

/**
 * Stop the tournament (admin only)
 * Clears event_date so tournament is no longer live
 */
export async function stopTournament() {
  const supabase = createDb();
  const user = await getAuthUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  // Check if user is admin
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", user.id)
    .single();

  const profileData = profile as { is_admin: boolean } | null;
  if (!profileData?.is_admin) {
    return { error: "Only admins can stop the tournament" };
  }

  // Clear event_date
  const { error: updateError } = await supabase
    .from("tournament")
    .update({
      event_date: null,
    } as never)
    .not("id", "is", null);

  if (updateError) {
    return { error: updateError.message };
  }

  revalidatePath("/bracket");
  revalidatePath("/dashboard");
  revalidatePath("/menu");

  return { success: true };
}

/**
 * Get tournament status for current user
 */
export async function getTournamentStatus(): Promise<TournamentStatus> {
  const supabase = createDb();
  const user = await getAuthUser();

  // Get tournament data first to include event_date in response
  const { data: tournament } = await supabase
    .from("tournament")
    .select("bracket_status, registration_status, event_date")
    .single();

  const tournamentData = tournament as { bracket_status: string; registration_status: string; event_date: string | null } | null;

  // Default response
  const defaultStatus: TournamentStatus = {
    status: "registration",
    userPlacement: null,
    isEliminated: false,
    teamId: null,
    eventDate: tournamentData?.event_date || null,
  };

  if (!user) return defaultStatus;

  // Get user's team
  const { data: profile } = await supabase
    .from("profiles")
    .select("team_id")
    .eq("id", user.id)
    .single();

  const profileData = profile as { team_id: string | null } | null;
  if (!profileData?.team_id) return defaultStatus;

  const teamId = profileData.team_id;
  defaultStatus.teamId = teamId;

  // If bracket not published, still in registration
  if (!tournamentData || tournamentData.bracket_status !== "published") {
    return defaultStatus;
  }

  defaultStatus.status = "in_progress";

  // Get all matches
  const matches = await getAllBracketMatches();

  // Tournament is over once every match has been played
  if (isBracketComplete(matches)) {
    defaultStatus.status = "complete";
  }

  // Check user's placement
  const placements = getPlacements(matches);
  if (placements.first === teamId) {
    defaultStatus.userPlacement = 1;
  } else if (placements.second === teamId) {
    defaultStatus.userPlacement = 2;
  } else if (placements.third === teamId) {
    defaultStatus.userPlacement = 3;
  } else if (placements.fourth === teamId) {
    defaultStatus.userPlacement = 4;
  }

  // Eliminated = lost a second time (in consolation), or lost in the
  // championship bracket with nowhere to drop to (very small brackets).
  const eliminated = matches.some(
    m => m.status === "complete" && m.loser_id === teamId && !m.next_loser_match_id && !m.is_finals
  );

  if (eliminated && !defaultStatus.userPlacement) {
    defaultStatus.isEliminated = true;
  }

  return defaultStatus;
}
