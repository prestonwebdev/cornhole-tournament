/**
 * Mock data for testing bracket logic
 * This file provides test data that doesn't touch the database
 *
 * BRACKET FORMAT: Consolation Bracket
 * - Winners Bracket: Plays for 1st and 2nd place
 * - Consolation Bracket: Plays for 3rd and 4th place
 */

import type { Profile, Team, Match, TeamWithPlayers } from "@/lib/types/database";
import { applyResult, buildBracket, getPlayableMatches } from "@/lib/bracket/engine";

// ============================================================================
// MOCK PROFILES (Players)
// ============================================================================

// Mock profiles: two players per team
const playerNames = [
  "Alice", "Bob", "Charlie", "Diana", "Evan", "Fiona", "George", "Hannah",
  "Ivan", "Julia", "Kevin", "Laura", "Mike", "Nina", "Oscar", "Penny",
  "Quinn", "Rachel", "Steve", "Tina", "Ulysses", "Vera", "Walter", "Xena",
  "Yusuf", "Zoe", "Adam", "Bella", "Chris", "Daisy", "Eric", "Faith",
  "Gary", "Holly", "Ian", "Jade", "Kyle", "Luna", "Mason", "Nora",
  "Owen", "Paige", "Quentin", "Rosa", "Sam", "Tara", "Uma", "Victor",
  "Wade", "Willow", "Xavier", "Yara", "Zack", "Amy", "Ben", "Chloe",
  "Dan", "Emma", "Frank", "Grace", "Henry", "Ivy", "Jack", "Kate",
  "Leo", "Mia", "Noah", "Olive", "Pete", "Ruby", "Seth", "Thea",
  "Vince", "Wren", "Yosef", "Zara", "Abe", "Bree", "Cal", "Dora"
];

export const mockProfiles: Profile[] = playerNames.map((name, index) => ({
  id: `p${index + 1}`,
  clerk_user_id: null,
  email: `${name.toLowerCase()}@test.com`,
  display_name: name,
  is_admin: false,
  team_id: `t${Math.floor(index / 2) + 1}`,
  created_at: "2024-01-01",
  updated_at: "2024-01-01",
}));

// ============================================================================
// MOCK TEAMS
// ============================================================================

// Mock teams (up to 40)
const teamNames = [
  "Corn Stars", "Hole in One", "Bag Daddies", "Toss Bosses",
  "Board Certified", "The Corntenders", "Sack Attack", "Kernel Sanders",
  "Maize Madness", "Husker Heroes", "Bag Raiders", "Corn Dawgs",
  "Toss Masters", "Hole Lotta Fun", "Bean Bag Bandits", "Cornucopia",
  "The Bag End", "Corn Fed", "Toss It Up", "Board Warriors",
  "Sack Masters", "Corn Crushers", "Hole Patrol", "Bag Ballers",
  "Toss Dynasty", "Corn Nation", "Board Dominators", "Sack City",
  "Hole Hunters", "Bag Brigade", "Corn Kings", "Toss Titans",
  "Shuck Norris", "Cornhole Heroes", "The Bagfathers", "Airmail Express",
  "Slide Rules", "Four Baggers", "Cob Squad", "Woody Wonders"
];

export const mockTeams: Team[] = teamNames.map((name, index) => ({
  id: `t${index + 1}`,
  name,
  player1_id: `p${index * 2 + 1}`,
  player2_id: `p${index * 2 + 2}`,
  invite_token: `token${index + 1}`,
  seed_number: index + 1,
  created_at: "2024-01-01",
  updated_at: "2024-01-01",
}));

// Helper to get teams with player data
export function getMockTeamsWithPlayers(count?: number): TeamWithPlayers[] {
  const teams = count ? mockTeams.slice(0, count) : mockTeams;
  return teams.map(team => ({
    ...team,
    player1: mockProfiles.find(p => p.id === team.player1_id) || null,
    player2: mockProfiles.find(p => p.id === team.player2_id) || null,
  }));
}

// ============================================================================
// BRACKET (uses the real engine in src/lib/bracket/engine.ts)
// ============================================================================


const TOURNAMENT_ID = "test-tournament-1";

interface TeamInMatch {
  id: string;
  name: string;
  player1_name?: string | null;
  player2_name?: string | null;
}

interface MatchWithTeams extends Match {
  team_a: TeamInMatch | null;
  team_b: TeamInMatch | null;
  winner: TeamInMatch | null;
  is_bye?: boolean;
}

function getTeamWithPlayers(teamId: string | null): TeamInMatch | null {
  const team = mockTeams.find(t => t.id === teamId);
  if (!team) return null;
  const player1 = mockProfiles.find(p => p.id === team.player1_id);
  const player2 = mockProfiles.find(p => p.id === team.player2_id);
  return {
    id: team.id,
    name: team.name,
    player1_name: player1?.display_name || null,
    player2_name: player2?.display_name || null,
  };
}

/** Refresh the joined team objects from the id columns. */
function withTeams(match: Match | MatchWithTeams): MatchWithTeams {
  return {
    ...match,
    team_a: getTeamWithPlayers(match.team_a_id),
    team_b: getTeamWithPlayers(match.team_b_id),
    winner: getTeamWithPlayers(match.winner_id),
    is_bye: false,
  };
}

/**
 * Generate a bracket for the first `teamCount` mock teams (2–40).
 * Byes are handled by the engine, so there are no bye matches to display.
 */
export function generateDynamicBracket(teamCount: number): MatchWithTeams[] {
  const teams = mockTeams.slice(0, Math.max(0, Math.min(mockTeams.length, teamCount)));
  return buildBracket(teams, { makeId: i => `m${i + 1}` }).map(m =>
    withTeams({
      ...m,
      tournament_id: TOURNAMENT_ID,
      started_at: null,
      completed_at: null,
      started_by: null,
      created_at: "2024-01-01",
      updated_at: "2024-01-01",
    })
  );
}

export const generateSeededBracket = (teamCount: number = 8) => generateDynamicBracket(teamCount);
export const generateEmptyBracket = generateSeededBracket;

/**
 * Record a result. Scores are oriented so the chosen winner has the higher
 * score. Advancement follows the bracket's stored routing.
 */
export function simulateMatchResult(
  matches: MatchWithTeams[],
  matchId: string,
  winnerId: string,
  scoreA: number,
  scoreB: number
): MatchWithTeams[] {
  const match = matches.find(m => m.id === matchId);
  if (!match) return matches;
  const high = Math.max(scoreA, scoreB);
  const low = Math.min(scoreA, scoreB) === high ? high - 1 : Math.min(scoreA, scoreB);
  const aWins = match.team_a_id === winnerId;
  const result = applyResult(matches, matchId, aWins ? high : low, aWins ? low : high);
  if ("error" in result) return matches;
  return result.matches.map(m => ({
    ...withTeams(m),
    completed_at: m.id === matchId ? new Date().toISOString() : m.completed_at,
  }));
}

/**
 * Start a match (set to in_progress)
 */
export function startMatch(
  matches: MatchWithTeams[],
  matchId: string,
  startedBy: string
): MatchWithTeams[] {
  return matches.map(match => {
    if (match.id === matchId && match.status === "pending" && match.team_a_id && match.team_b_id) {
      return {
        ...match,
        status: "in_progress" as const,
        started_at: new Date().toISOString(),
        started_by: startedBy,
      };
    }
    return match;
  });
}

// ============================================================================
// PRE-BUILT SCENARIOS FOR TESTING
// ============================================================================

const seedOf = (teamId: string | null) => mockTeams.find(t => t.id === teamId)?.seed_number ?? 99;

/** Play every playable match matching `shouldPlay`; the better seed wins. */
function playWhile(matches: MatchWithTeams[], shouldPlay: (m: MatchWithTeams) => boolean): MatchWithTeams[] {
  let current = matches;
  for (;;) {
    const next = getPlayableMatches(current).find(shouldPlay);
    if (!next) return current;
    const winner = seedOf(next.team_a_id) <= seedOf(next.team_b_id) ? next.team_a_id! : next.team_b_id!;
    current = simulateMatchResult(current, next.id, winner, 21, 15);
  }
}

/** 8-team bracket with no results yet */
export function get8TeamFreshBracket(): MatchWithTeams[] {
  return generateDynamicBracket(8);
}

/** 8-team bracket with championship round 1 complete */
export function get8TeamRound1Complete(): MatchWithTeams[] {
  return playWhile(get8TeamFreshBracket(), m => m.bracket_type === "winners" && m.round_number === 1);
}

/** 8-team bracket with championship semifinals and consolation round 1 complete */
export function get8TeamSemisComplete(): MatchWithTeams[] {
  return playWhile(get8TeamFreshBracket(), m =>
    m.bracket_type === "winners" ? m.round_number <= 2 : m.round_number <= 1
  );
}

/** 8-team bracket with both finals ready to play */
export function get8TeamFinalsReady(): MatchWithTeams[] {
  return playWhile(get8TeamFreshBracket(), m => !m.is_finals);
}

/** 8-team bracket complete */
export function get8TeamComplete(): MatchWithTeams[] {
  return playWhile(get8TeamFreshBracket(), () => true);
}

/** 4-team bracket with no results yet */
export function get4TeamFreshBracket(): MatchWithTeams[] {
  return generateDynamicBracket(4);
}

/** 4-team bracket complete */
export function get4TeamComplete(): MatchWithTeams[] {
  return playWhile(get4TeamFreshBracket(), () => true);
}

// Legacy alias
export const get8TeamHalfway = get8TeamSemisComplete;

export type { MatchWithTeams };
