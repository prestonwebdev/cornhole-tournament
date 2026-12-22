"use client";

import { useState, useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, RotateCcw, Users, Plus, Minus, ChevronDown } from "lucide-react";
import { useDemoMode } from "@/lib/hooks/use-demo-mode";
import { useMockBracket } from "@/lib/test-data";
import { buildBracket } from "@/lib/bracket/engine";
import { mockTeams, mockProfiles } from "@/lib/test-data";
import { BracketView } from "./bracket-view";
import { startMatch, completeMatch, resetMatchScore } from "@/lib/actions/match";
import type { Match } from "@/lib/types/database";

type TeamInMatch = {
  id: string;
  name: string;
  player1_id?: string | null;
  player2_id?: string | null;
  player1_name?: string | null;
  player2_name?: string | null;
};

type MatchWithTeams = Match & {
  team_a: TeamInMatch | null;
  team_b: TeamInMatch | null;
  winner: TeamInMatch | null;
  is_bye?: boolean;
};

type RegisteredTeam = {
  id: string;
  name: string;
  seed_number: number | null;
  player1_id: string | null;
  player2_id: string | null;
};

type NextMatchData = {
  id: string;
  bracket_type: "winners" | "consolation";
  round_number: number;
  match_number: number;
  team_a_id: string | null;
  team_b_id: string | null;
  team_a: TeamInMatch | null;
  team_b: TeamInMatch | null;
  status: "pending" | "in_progress" | "complete";
  is_finals: boolean;
};

interface BracketDemoWrapperProps {
  realMatches: MatchWithTeams[];
  /** Tournament started: bracket locked, players can start/score matches. */
  isLive: boolean;
  /** Seeding salt, so the fallback preview matches the server's bracket. */
  tournamentId: string;
  isAdmin?: boolean;
  registeredTeams?: RegisteredTeam[];
  userTeamId?: string | null;
  nextMatch?: NextMatchData | null;
  userRecord?: { wins: number; losses: number };
  opponentRecord?: { wins: number; losses: number };
}

// Fallback when no matches are stored yet: build the same bracket the server
// would (same engine, same per-season seeding) from the registered teams.
function generatePreviewBracket(teams: RegisteredTeam[], tournamentId: string): MatchWithTeams[] {
  if (teams.length < 2) return [];
  const nameOf = new Map(teams.map(t => [t.id, t.name]));
  const team = (id: string | null) => (id ? { id, name: nameOf.get(id) ?? "TBD" } : null);
  return buildBracket(teams, { seedSalt: tournamentId, makeId: i => `preview-${i + 1}` }).map(m => ({
    ...m,
    tournament_id: tournamentId,
    started_at: null,
    completed_at: null,
    started_by: null,
    created_at: "",
    updated_at: "",
    team_a: team(m.team_a_id),
    team_b: team(m.team_b_id),
    winner: null,
  })) as unknown as MatchWithTeams[];
}

export function BracketDemoWrapper({
  realMatches,
  isLive,
  tournamentId,
  isAdmin = false,
  registeredTeams = [],
  userTeamId,
  nextMatch,
  userRecord,
  opponentRecord,
}: BracketDemoWrapperProps) {
  const router = useRouter();
  const demoMode = useDemoMode();
  const bracket = useMockBracket("4-team-fresh");
  const [selectedTeamId, setSelectedTeamId] = useState<string>("t1");
  const [showTeamSelector, setShowTeamSelector] = useState(false);

  // Generate preview bracket from registered teams
  const previewBracket = useMemo(() => {
    return generatePreviewBracket(registeredTeams, tournamentId);
  }, [registeredTeams, tournamentId]);

  // Don't show anything until demo mode state is loaded
  if (!demoMode.isLoaded) {
    return null;
  }

  // DEMO MODE: Show mock bracket with controls (admin only)
  if (demoMode.isEnabled && isAdmin) {
    const selectedTeam = mockTeams.find(t => t.id === selectedTeamId);
    const selectedPlayer = mockProfiles.find(p => p.team_id === selectedTeamId);

    const handleStartMatch = (matchId: string) => {
      bracket.startMatch(matchId);
    };

    const handleCompleteMatch = (matchId: string, scoreA: number, scoreB: number) => {
      const match = bracket.getMatch(matchId);
      if (!match) return;
      const winnerId = scoreA > scoreB ? match.team_a_id : match.team_b_id;
      if (!winnerId) return;
      bracket.recordResult(matchId, winnerId, scoreA, scoreB);
    };

    const bracketSize = Math.max(2, 2 ** Math.ceil(Math.log2(Math.max(1, bracket.teamCount))));
    const emptySlots = bracketSize - bracket.teamCount;

    return (
      <div
        className="space-y-4"
      >
        {/* Demo Mode Banner */}
        <div className="bg-purple-500/20 border border-purple-500/30 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-5 w-5 text-purple-400" />
              <span className="font-medium text-purple-300">Demo Mode</span>
            </div>
            <button
              onClick={() => bracket.reset()}
              className="flex items-center gap-1 text-sm text-purple-300 hover:text-purple-200"
            >
              <RotateCcw className="h-4 w-4" />
              Reset
            </button>
          </div>

          {/* Team Count Control */}
          <div className="flex items-center justify-between mb-3 p-3 bg-white/5 rounded-xl">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-blue-400" />
              <span className="text-sm text-white">Teams</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => bracket.setTeamCount(bracket.teamCount - 1)}
                disabled={bracket.teamCount <= 0}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
              >
                <Minus className="h-4 w-4 text-white" />
              </button>
              <span className="text-xl font-bold text-white w-8 text-center">{bracket.teamCount}</span>
              <button
                onClick={() => bracket.setTeamCount(bracket.teamCount + 1)}
                disabled={bracket.teamCount >= mockTeams.length}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
              >
                <Plus className="h-4 w-4 text-white" />
              </button>
            </div>
          </div>

          {/* Bracket Size Indicator */}
          <div className="text-xs text-white/40 text-center mb-3">
            {bracketSize}-Team Bracket
            {emptySlots > 0 && (
              <span className="text-yellow-400 ml-2">
                ({emptySlots} {emptySlots === 1 ? "bye" : "byes"})
              </span>
            )}
          </div>

          {/* Team Perspective Selector */}
          <div>
            <button
              onClick={() => setShowTeamSelector(!showTeamSelector)}
              className="w-full flex items-center justify-between p-3 bg-white/5 rounded-xl"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-purple-500/20 flex items-center justify-center text-purple-400 font-bold text-sm">
                  {selectedTeam?.name.charAt(0) || "?"}
                </div>
                <div className="text-left">
                  <p className="text-white text-sm font-medium">{selectedTeam?.name || "Select Team"}</p>
                  <p className="text-white/40 text-xs">Viewing as {selectedPlayer?.display_name}</p>
                </div>
              </div>
              <ChevronDown className={`h-5 w-5 text-white/50 transition-transform ${showTeamSelector ? "rotate-180" : ""}`} />
            </button>

            {showTeamSelector && (
              <div className="mt-2 bg-white/5 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                {mockTeams.slice(0, bracket.teamCount).map((team) => {
                  const player = mockProfiles.find(p => p.team_id === team.id);
                  return (
                    <button
                      key={team.id}
                      onClick={() => {
                        setSelectedTeamId(team.id);
                        setShowTeamSelector(false);
                      }}
                      className={`w-full flex items-center gap-3 p-3 hover:bg-white/5 transition-colors ${
                        selectedTeamId === team.id ? "bg-purple-500/20" : ""
                      }`}
                    >
                      <div className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-white text-xs font-bold">
                        {team.name.charAt(0)}
                      </div>
                      <div className="text-left">
                        <p className="text-white text-sm">{team.name}</p>
                        <p className="text-white/40 text-xs">{player?.display_name}</p>
                      </div>
                    </button>
                  );
                })}
                {bracket.teamCount === 0 && (
                  <div className="p-3 text-center text-white/40 text-sm">
                    No teams registered yet
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Demo Bracket */}
        <BracketView
          matches={bracket.matches}
          onStartMatch={handleStartMatch}
          onCompleteMatch={handleCompleteMatch}
          canUserInteract={true}
          userTeamId={selectedTeamId}
        />
      </div>
    );
  }

  // Server action handlers
  const handleStartMatch = async (matchId: string) => {
    await startMatch(matchId);
    router.refresh();
  };

  const handleCompleteMatch = async (matchId: string, scoreA: number, scoreB: number) => {
    await completeMatch(matchId, scoreA, scoreB);
    router.refresh();
  };

  const handleResetMatchScore = async (matchId: string) => {
    await resetMatchScore(matchId);
    router.refresh();
  };

  // Not enough full teams for a bracket yet
  if (registeredTeams.length < 2) {
    return (
      <div
        className="space-y-4"
      >
        {/* Header */}
        <div className="pt-4">
          <h1 className="text-2xl font-bold text-white">Bracket</h1>
          <p className="text-white/60 text-sm tabular-nums">
            {registeredTeams.length} team{registeredTeams.length === 1 ? "" : "s"} registered
          </p>
        </div>

        <div className="flex items-center justify-center min-h-[50vh]">
          <div className="bg-white/5 rounded-2xl p-8 text-center max-w-sm w-full">
            <div
              className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center mx-auto mb-4"
            >
              <Users className="h-8 w-8 text-white/40" />
            </div>
            <h2
              className="text-xl font-semibold text-white mb-2"
            >
              {registeredTeams.length === 0 ? "No Teams Yet" : "Waiting for More Teams"}
            </h2>
            <p
              className="text-white/60 text-sm"
            >
              The bracket appears once two teams are full, and updates as more teams sign up.
            </p>
          </div>
        </div>
      </div>
    );
  }


  // Use real matches if available, otherwise use preview
  const displayMatches = realMatches.length > 0 ? realMatches : previewBracket;

  return (
    <div
      className="space-y-4"
    >
      {/* Header */}
      <div className="pt-4">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold text-white">Bracket</h1>
          {!isLive && (
            <span className="px-2 py-0.5 text-xs font-medium bg-yellow-500/20 text-yellow-400 rounded-full">
              Preview
            </span>
          )}
        </div>
        <p className="text-white/60 text-sm tabular-nums">
          {registeredTeams.length} team{registeredTeams.length === 1 ? "" : "s"} registered
        </p>
      </div>

      {!isLive && (
        <p className="bg-yellow-500/10 border border-yellow-500/20 rounded-xl px-4 py-3 text-sm text-yellow-100/80 text-pretty">
          Matchups will change as more teams sign up. The bracket locks when the tournament starts.
        </p>
      )}

      {/* Bracket View */}
      <BracketView
        matches={displayMatches}
        canUserInteract={isLive || isAdmin}
        onStartMatch={handleStartMatch}
        onCompleteMatch={handleCompleteMatch}
        onResetMatch={handleResetMatchScore}
        userTeamId={userTeamId}
        isAdmin={isAdmin}
      />
    </div>
  );
}
