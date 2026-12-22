import { describe, expect, it } from "vitest";
import {
  applyResult,
  buildBracket,
  getPlacements,
  getPlayableMatches,
  isBracketComplete,
  normalizeSeeds,
  seedOrder,
  undoResult,
  type BracketMatch,
} from "./engine";

const teams = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}`, seed_number: i + 1 }));

const build = (n: number) => buildBracket(teams(n), { makeId: i => `m${i + 1}` });

/** Deterministic PRNG so failures are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Play the whole bracket with random winners, asserting invariants along the way. */
function playOut(n: number, seed: number) {
  let matches = build(n);
  const random = rng(seed);
  const games = new Map<string, number>();
  let guard = 0;

  while (!isBracketComplete(matches)) {
    const playable = getPlayableMatches(matches);
    // The core bug from last year: unplayed matches but nothing playable.
    expect(playable.length, `deadlock with ${n} teams`).toBeGreaterThan(0);
    const match = playable[Math.floor(random() * playable.length)];
    const aWins = random() < 0.5;

    // A slot that receives a team must be empty — nobody gets overwritten.
    for (const [nextId, slot] of [
      [match.next_winner_match_id, match.next_winner_slot],
      [match.next_loser_match_id, match.next_loser_slot],
    ] as const) {
      if (!nextId) continue;
      const next = matches.find(m => m.id === nextId)!;
      expect(slot === "a" ? next.team_a_id : next.team_b_id).toBeNull();
    }

    const result = applyResult(matches, match.id, aWins ? 21 : 15, aWins ? 15 : 21);
    if ("error" in result) throw new Error(result.error);
    matches = result.matches;
    for (const id of [match.team_a_id!, match.team_b_id!]) games.set(id, (games.get(id) ?? 0) + 1);
    expect(++guard).toBeLessThan(1000);
  }
  return { matches, games };
}

describe("seedOrder", () => {
  it("matches standard bracket seeding", () => {
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(seedOrder(16)).toEqual([1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11]);
  });
});

describe("buildBracket structure", () => {
  it("builds nothing for fewer than 2 teams", () => {
    expect(build(0)).toEqual([]);
    expect(build(1)).toEqual([]);
  });

  it.each([4, 8, 16, 32, 64])("full %i-team bracket has N-1 championship and N-3 consolation matches", n => {
    const matches = build(n);
    expect(matches.filter(m => m.bracket_type === "winners")).toHaveLength(n - 1);
    expect(matches.filter(m => m.bracket_type === "consolation")).toHaveLength(n - 3);
  });

  it("8 teams reproduces the original layout", () => {
    const matches = build(8);
    const rounds = (type: string) =>
      [1, 2, 3].map(r => matches.filter(m => m.bracket_type === type && m.round_number === r).length);
    expect(rounds("winners")).toEqual([4, 2, 1]);
    expect(rounds("consolation")).toEqual([2, 2, 1]);
  });

  it.each(Array.from({ length: 39 }, (_, i) => i + 2))("%i teams: every match gets exactly two teams", n => {
    const matches = build(n);
    // Each match's two slots are each filled by exactly one source.
    const incoming = new Map<string, number>();
    for (const m of matches) {
      incoming.set(m.id, (m.team_a_id ? 1 : 0) + (m.team_b_id ? 1 : 0));
    }
    for (const m of matches) {
      for (const id of [m.next_winner_match_id, m.next_loser_match_id]) {
        if (id) incoming.set(id, incoming.get(id)! + 1);
      }
    }
    for (const m of matches) expect(incoming.get(m.id), `match ${m.match_number}`).toBe(2);

    // Every team is placed exactly once at the start.
    const placed = matches.flatMap(m => [m.team_a_id, m.team_b_id]).filter(Boolean);
    expect(new Set(placed).size).toBe(n);
    expect(placed).toHaveLength(n);

    // One final per bracket.
    expect(matches.filter(m => m.bracket_type === "winners" && m.is_finals)).toHaveLength(1);
    expect(matches.filter(m => m.bracket_type === "consolation" && m.is_finals)).toHaveLength(n >= 4 ? 1 : 0);
  });

  it("handles messy seeds: duplicates, gaps and unseeded teams", () => {
    const matches = buildBracket(
      [
        { id: "x", seed_number: null, created_at: "2026-01-02" },
        { id: "y", seed_number: 5 },
        { id: "z", seed_number: 5 },
        { id: "w", seed_number: null, created_at: "2026-01-01" },
        { id: "v", seed_number: 1 },
      ],
      { makeId: i => `m${i}` },
    );
    const placed = matches.flatMap(m => [m.team_a_id, m.team_b_id]).filter(Boolean);
    expect(new Set(placed)).toEqual(new Set(["v", "w", "x", "y", "z"]));
  });
});

describe("playing a full tournament", () => {
  const counts = Array.from({ length: 39 }, (_, i) => i + 2);

  it.each(counts)("%i teams: never gets stuck and crowns 1st-4th", n => {
    for (let trial = 0; trial < 25; trial++) {
      const { matches, games } = playOut(n, n * 1000 + trial);
      const p = getPlacements(matches);

      expect(p.first).not.toBeNull();
      expect(p.second).not.toBeNull();
      if (n >= 3) expect(p.third).not.toBeNull();
      if (n >= 4) expect(p.fourth).not.toBeNull();
      const podium = [p.first, p.second, p.third, p.fourth].filter(Boolean);
      expect(new Set(podium).size).toBe(podium.length);

      // Everyone plays, and with 4+ teams everyone gets at least two games.
      expect(games.size).toBe(n);
      const k = Math.log2(Math.max(2, 2 ** Math.ceil(Math.log2(n))));
      for (const [, played] of games) {
        if (n >= 4) expect(played).toBeGreaterThanOrEqual(2);
        expect(played).toBeLessThanOrEqual(Math.max(k, 2 * k - 2));
      }
    }
  });
});

describe("changing results", () => {
  const playFirst = (matches: BracketMatch[]) => {
    const first = getPlayableMatches(matches)[0];
    const r = applyResult(matches, first.id, 21, 10);
    if ("error" in r) throw new Error(r.error);
    return { first, matches: r.matches };
  };

  it("correcting a score moves the right teams", () => {
    const { first, matches } = playFirst(build(8));
    const fixed = applyResult(matches, first.id, 10, 21);
    if ("error" in fixed) throw new Error(fixed.error);
    const winnerNext = fixed.matches.find(m => m.id === first.next_winner_match_id)!;
    const loserNext = fixed.matches.find(m => m.id === first.next_loser_match_id)!;
    expect([winnerNext.team_a_id, winnerNext.team_b_id]).toContain(first.team_b_id);
    expect([winnerNext.team_a_id, winnerNext.team_b_id]).not.toContain(first.team_a_id);
    expect([loserNext.team_a_id, loserNext.team_b_id]).toContain(first.team_a_id);
  });

  it("undo clears both downstream slots", () => {
    const original = build(8);
    const { first, matches } = playFirst(original);
    const undone = undoResult(matches, first.id);
    if ("error" in undone) throw new Error(undone.error);
    expect(undone.matches).toEqual(original);
  });

  it("refuses to change a result once the next match has started", () => {
    let matches = build(4);
    for (const m of getPlayableMatches(matches)) {
      const r = applyResult(matches, m.id, 21, 0);
      if ("error" in r) throw new Error(r.error);
      matches = r.matches;
    }
    const final = matches.find(m => m.is_finals && m.bracket_type === "winners")!;
    matches = matches.map(m => (m.id === final.id ? { ...m, status: "in_progress" as const } : m));
    const semi = matches.find(m => m.next_winner_match_id === final.id)!;
    expect(applyResult(matches, semi.id, 0, 21)).toEqual({ error: "downstream_started" });
    expect(undoResult(matches, semi.id)).toEqual({ error: "downstream_started" });
  });

  it("rejects ties and negative scores", () => {
    const matches = build(4);
    const m = getPlayableMatches(matches)[0];
    expect(applyResult(matches, m.id, 21, 21)).toEqual({ error: "tied" });
    expect(applyResult(matches, m.id, -1, 21)).toEqual({ error: "negative" });
  });
});

describe("fair random seeding", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `team-${i + 1}` }));
  const order = (teams: { id: string; seed_number?: number | null }[], salt = "season-2026") =>
    normalizeSeeds(teams, salt).map(t => t.id);

  it("doesn't depend on signup order", () => {
    const teams = ids(12);
    const signedUpInOrder = order(teams);
    const signedUpReversed = order([...teams].reverse());
    expect(signedUpReversed).toEqual(signedUpInOrder);
    // and the first team to sign up isn't automatically the top seed
    const firstSeeds = Array.from({ length: 20 }, (_, s) => order(ids(12), `s${s}`)[0]);
    expect(new Set(firstSeeds).size).toBeGreaterThan(1);
  });

  it("keeps existing teams in the same relative order as new teams join", () => {
    const before = order(ids(9));
    const after = order(ids(10));
    expect(after.filter(id => id !== "team-10")).toEqual(before);
  });

  it("gives a fresh draw each season", () => {
    expect(order(ids(16), "season-2026")).not.toEqual(order(ids(16), "season-2027"));
    expect(order(ids(16), "season-2026")).toEqual(order(ids(16), "season-2026"));
  });

  it("still puts manually seeded teams first", () => {
    const teams = [...ids(6), { id: "favorite", seed_number: 1 }];
    expect(order(teams)[0]).toBe("favorite");
  });
});
