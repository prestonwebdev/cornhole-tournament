import { createDb } from "@/lib/supabase/server";
import { getProfile } from "@/lib/actions/auth";
import { getUserNextMatch, getMatchRecords } from "@/lib/actions/match";
import { BracketDemoWrapper } from "@/components/bracket/bracket-demo-wrapper";
import type { Tournament, Match } from "@/lib/types/database";
import { isTournamentLive } from "@/lib/tournament-state";

type MatchWithTeams = Match & {
  team_a: { id: string; name: string } | null;
  team_b: { id: string; name: string } | null;
  winner: { id: string; name: string } | null;
};

type RegisteredTeam = {
  id: string;
  name: string;
  seed_number: number | null;
  player1_id: string | null;
  player2_id: string | null;
};

export default async function BracketPage() {
  const supabase = createDb();
  const profile = await getProfile();

  const [nextMatch] = await Promise.all([
    getUserNextMatch(),
  ]);

  // Get tournament status
  const { data: tournamentData } = await supabase
    .from("tournament")
    .select("*")
    .single();

  const tournament = tournamentData as Tournament | null;
  const isAdmin = profile?.is_admin ?? false;
  // Before the admin starts the tournament, everyone sees a read-only preview.
  const isLive = isTournamentLive(tournament?.event_date);

  // Get matches for the bracket
  let matches: MatchWithTeams[] = [];
  if (tournament) {
    const { data: matchesData } = await supabase
      .from("matches")
      .select(`
        *,
        team_a:teams!matches_team_a_id_fkey(id, name),
        team_b:teams!matches_team_b_id_fkey(id, name),
        winner:teams!matches_winner_id_fkey(id, name)
      `)
      .eq("tournament_id", tournament.id)
      .order("bracket_type")
      .order("round_number")
      .order("position_in_round");

    matches = (matchesData || []) as unknown as MatchWithTeams[];
  }

  // Get registered teams (complete teams with both players)
  const { data: teamsData } = await supabase
    .from("teams")
    .select("id, name, seed_number, player1_id, player2_id")
    .not("player1_id", "is", null)
    .not("player2_id", "is", null)
    .order("seed_number", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });

  const registeredTeams = (teamsData || []) as RegisteredTeam[];

  // Get records if user has a next match
  let matchRecords: { userRecord: { wins: number; losses: number } | null; opponentRecord: { wins: number; losses: number } | null } | null = null;
  if (nextMatch && profile?.team_id) {
    matchRecords = await getMatchRecords(nextMatch, profile.team_id);
  }

  return (
    <BracketDemoWrapper
      realMatches={matches}
      isLive={isLive}
      tournamentId={tournament?.id ?? ""}
      isAdmin={isAdmin}
      registeredTeams={registeredTeams}
      userTeamId={profile?.team_id || null}
      nextMatch={nextMatch}
      userRecord={matchRecords?.userRecord || undefined}
      opponentRecord={matchRecords?.opponentRecord || undefined}
    />
  );
}
