"use client";

import { useState, useCallback } from "react";
import {
  type MatchWithTeams,
  get8TeamFreshBracket,
  get8TeamRound1Complete,
  get8TeamSemisComplete,
  get8TeamFinalsReady,
  get8TeamComplete,
  get4TeamFreshBracket,
  get4TeamComplete,
  generateDynamicBracket,
  startMatch as startMatchUtil,
  simulateMatchResult,
  mockTeams,
} from "./mock-data";

export type BracketScenario =
  | "8-team-fresh"
  | "8-team-round1"
  | "8-team-semis"
  | "8-team-finals-ready"
  | "8-team-complete"
  | "4-team-fresh"
  | "4-team-complete";

const scenarioLoaders: Record<BracketScenario, () => MatchWithTeams[]> = {
  "8-team-fresh": get8TeamFreshBracket,
  "8-team-round1": get8TeamRound1Complete,
  "8-team-semis": get8TeamSemisComplete,
  "8-team-finals-ready": get8TeamFinalsReady,
  "8-team-complete": get8TeamComplete,
  "4-team-fresh": get4TeamFreshBracket,
  "4-team-complete": get4TeamComplete,
};

export function useMockBracket(initialScenario: BracketScenario = "8-team-fresh") {
  const [matches, setMatches] = useState<MatchWithTeams[]>(() =>
    scenarioLoaders[initialScenario]()
  );
  const [scenario, setScenario] = useState<BracketScenario>(initialScenario);
  const [teamCount, setTeamCountState] = useState<number>(
    initialScenario.startsWith("4") ? 4 : 8
  );

  // Load a different scenario
  const loadScenario = useCallback((newScenario: BracketScenario) => {
    setMatches(scenarioLoaders[newScenario]());
    setScenario(newScenario);
    setTeamCountState(newScenario.startsWith("4") ? 4 : 8);
  }, []);

  // Set team count and generate dynamic bracket
  const setTeamCount = useCallback((count: number) => {
    const clampedCount = Math.max(0, Math.min(mockTeams.length, count));
    setTeamCountState(clampedCount);
    setMatches(generateDynamicBracket(clampedCount));
    // Update scenario based on bracket size
    if (clampedCount <= 4) setScenario("4-team-fresh");
    else setScenario("8-team-fresh");
  }, []);

  // Reset to current scenario's initial state (or a fresh bracket for a
  // custom team count)
  const reset = useCallback(() => {
    const scenarioCount = scenario.startsWith("4") ? 4 : 8;
    setMatches(teamCount === scenarioCount ? scenarioLoaders[scenario]() : generateDynamicBracket(teamCount));
  }, [scenario, teamCount]);

  // Play one random playable match (for quickly stress-testing a bracket)
  const playRandomMatch = useCallback(() => {
    setMatches(prev => {
      const playable = prev.filter(m => m.team_a_id && m.team_b_id && m.status !== "complete");
      if (playable.length === 0) return prev;
      const match = playable[Math.floor(Math.random() * playable.length)];
      const winnerId = Math.random() < 0.5 ? match.team_a_id! : match.team_b_id!;
      return simulateMatchResult(prev, match.id, winnerId, 21, Math.floor(Math.random() * 21));
    });
  }, []);

  // Start a match
  const startMatch = useCallback((matchId: string, startedBy: string = "p1") => {
    setMatches(prev => startMatchUtil(prev, matchId, startedBy));
  }, []);

  // Record a match result; winner/loser advance automatically
  const recordResult = useCallback((
    matchId: string,
    winnerId: string,
    scoreA: number,
    scoreB: number,
  ) => {
    setMatches(prev => simulateMatchResult(prev, matchId, winnerId, scoreA, scoreB));
  }, []);

  // Get matches by bracket type
  const getWinnersMatches = useCallback(() =>
    matches.filter(m => m.bracket_type === "winners"),
    [matches]
  );

  const getConsolationMatches = useCallback(() =>
    matches.filter(m => m.bracket_type === "consolation"),
    [matches]
  );

  // Get finals matches
  const getWinnersFinals = useCallback(() =>
    matches.find(m => m.bracket_type === "winners" && m.is_finals),
    [matches]
  );

  const getConsolationFinals = useCallback(() =>
    matches.find(m => m.bracket_type === "consolation" && m.is_finals),
    [matches]
  );

  // Get matches by round
  const getMatchesByRound = useCallback((bracketType: "winners" | "consolation", round: number) =>
    matches.filter(m => m.bracket_type === bracketType && m.round_number === round),
    [matches]
  );

  // Get a specific match
  const getMatch = useCallback((matchId: string) =>
    matches.find(m => m.id === matchId),
    [matches]
  );

  // Get pending matches (both teams assigned, no winner yet)
  const getPendingMatches = useCallback(() =>
    matches.filter(m => m.team_a_id && m.team_b_id && !m.winner_id),
    [matches]
  );

  // Get completed matches
  const getCompletedMatches = useCallback(() =>
    matches.filter(m => m.winner_id),
    [matches]
  );

  // Get teams available for the bracket
  const getTeams = useCallback(() => mockTeams, []);

  return {
    // State
    matches,
    scenario,
    teamCount,

    // Actions
    loadScenario,
    reset,
    startMatch,
    recordResult,
    playRandomMatch,
    setTeamCount,

    // Selectors
    getWinnersMatches,
    getConsolationMatches,
    getWinnersFinals,
    getConsolationFinals,
    getMatchesByRound,
    getMatch,
    getPendingMatches,
    getCompletedMatches,
    getTeams,

    // Available scenarios
    scenarios: Object.keys(scenarioLoaders) as BracketScenario[],
  };
}
