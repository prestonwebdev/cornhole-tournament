/**
 * Bracket engine — pure functions, no database access.
 *
 * FORMAT: Championship + Consolation
 * - Championship bracket (bracket_type "winners"): single elimination.
 *   The final decides 1st and 2nd place.
 * - Consolation bracket: every team that loses in the championship bracket
 *   (except in the final) drops in here. Lose again and you're out.
 *   The consolation final decides 3rd and 4th place.
 *
 * Structure for a bracket of size P (next power of two ≥ team count):
 * - Championship rounds 1..k where k = log2(P).
 * - Consolation round 1 pairs up championship round-1 losers.
 * - For each championship round r = 2..k-1:
 *     a "drop-in" round (consolation survivors vs. round-r losers), then
 *     a "reduce" round pairing up the survivors.
 * - That gives P - 3 consolation matches, ending in the consolation final.
 *
 * Byes: the full P-sized structure is built first, then every match that can
 * never get two real teams is removed, and the teams that would have passed
 * through it are routed straight to the next real match. Every match that is
 * stored is therefore guaranteed to eventually receive two teams, so the
 * bracket cannot get stuck waiting on a team that will never arrive.
 *
 * Routing is stored explicitly (next match id + slot) for both the winner and
 * the loser, so there is no guessing based on match position.
 */

export type Slot = "a" | "b";
export type BracketType = "winners" | "consolation";
export type MatchStatus = "pending" | "in_progress" | "complete";

export interface BracketTeamInput {
  id: string;
  seed_number?: number | null;
  created_at?: string | null;
}

/** The routing/result fields the engine cares about. DB rows are a superset. */
export interface BracketMatch {
  id: string;
  bracket_type: BracketType;
  round_number: number;
  position_in_round: number;
  match_number: number;
  team_a_id: string | null;
  team_b_id: string | null;
  next_winner_match_id: string | null;
  next_winner_slot: Slot | null;
  next_loser_match_id: string | null;
  next_loser_slot: Slot | null;
  is_finals: boolean;
  status: MatchStatus;
  score_a: number | null;
  score_b: number | null;
  winner_id: string | null;
  loser_id: string | null;
}

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

/**
 * Order teams by seed and assign seeds 1..N with no gaps or duplicates.
 *
 * Teams with an explicit seed_number come first. Everyone else is placed by a
 * stable pseudo-random key (hash of salt + team id), so seeding — and who gets
 * byes — doesn't depend on signup order, and a new team joining slots in
 * without reshuffling the relative order of existing teams. Pass a per-season
 * salt (e.g. the tournament id) for a fresh draw each year.
 */
export function normalizeSeeds<T extends BracketTeamInput>(
  teams: T[],
  salt: string = "",
): (T & { seed_number: number })[] {
  return teams
    .map((team, index) => ({ team, index, key: seedKey(salt, team.id) }))
    .sort((x, y) => {
      const sx = x.team.seed_number ?? Number.POSITIVE_INFINITY;
      const sy = y.team.seed_number ?? Number.POSITIVE_INFINITY;
      if (sx !== sy) return sx - sy;
      if (x.key !== y.key) return x.key - y.key;
      return x.index - y.index;
    })
    .map(({ team }, i) => ({ ...team, seed_number: i + 1 }));
}

/** FNV-1a 32-bit hash: a stable, well-spread sort key for a team. */
function seedKey(salt: string, id: string): number {
  let h = 0x811c9dc5;
  const input = `${salt}:${id}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Standard bracket seed order, e.g. size 8 → [1, 8, 4, 5, 2, 7, 3, 6]. */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap(s => [s, n + 1 - s]);
  }
  return order;
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

// ---------------------------------------------------------------------------
// Bracket generation
// ---------------------------------------------------------------------------

type Source =
  | { kind: "seed"; teamId: string | null }
  | { kind: "winner" | "loser"; node: number };

interface Node {
  bracket: BracketType;
  round: number;
  position: number; // 0-based within round
  a: Source;
  b: Source;
  next: { winner?: { node: number; slot: Slot }; loser?: { node: number; slot: Slot } };
}

export interface BuildOptions {
  /** Id generator for matches. Defaults to crypto.randomUUID(). */
  makeId?: (index: number) => string;
  /** Salt for the stable random seeding of unseeded teams (e.g. tournament id). */
  seedSalt?: string;
}

/**
 * Build a full bracket for any number of teams ≥ 2.
 * Returns only real matches (byes are removed), with routing filled in.
 */
export function buildBracket(teams: BracketTeamInput[], options: BuildOptions = {}): BracketMatch[] {
  if (teams.length < 2) return [];

  const makeId = options.makeId ?? (() => crypto.randomUUID());
  const seeded = normalizeSeeds(teams, options.seedSalt);
  const teamBySeed = new Map(seeded.map(t => [t.seed_number, t.id]));

  const P = Math.max(2, nextPowerOfTwo(seeded.length));
  const k = Math.log2(P);
  const nodes: Node[] = [];

  const addNode = (bracket: BracketType, round: number, position: number, a: Source, b: Source) => {
    nodes.push({ bracket, round, position, a, b, next: {} });
    return nodes.length - 1;
  };
  const link = (from: number, outcome: "winner" | "loser", to: number, slot: Slot) => {
    nodes[from].next[outcome] = { node: to, slot };
  };

  // ---- Championship bracket ----
  const order = seedOrder(P);
  let prevRound: number[] = [];
  for (let i = 0; i < P / 2; i++) {
    const seedA = order[2 * i];
    const seedB = order[2 * i + 1];
    prevRound.push(addNode("winners", 1, i,
      { kind: "seed", teamId: teamBySeed.get(seedA) ?? null },
      { kind: "seed", teamId: teamBySeed.get(seedB) ?? null },
    ));
  }
  const winnersRounds: number[][] = [prevRound];
  for (let r = 2; r <= k; r++) {
    const round: number[] = [];
    for (let i = 0; i < prevRound.length / 2; i++) {
      const fa = prevRound[2 * i];
      const fb = prevRound[2 * i + 1];
      const id = addNode("winners", r, i, { kind: "winner", node: fa }, { kind: "winner", node: fb });
      link(fa, "winner", id, "a");
      link(fb, "winner", id, "b");
      round.push(id);
    }
    winnersRounds.push(round);
    prevRound = round;
  }

  // ---- Consolation bracket (needs at least 4 slots) ----
  if (k >= 2) {
    let cRound = 1;
    const w1 = winnersRounds[0];
    let current: number[] = [];
    for (let i = 0; i < w1.length / 2; i++) {
      const fa = w1[2 * i];
      const fb = w1[2 * i + 1];
      const id = addNode("consolation", cRound, i, { kind: "loser", node: fa }, { kind: "loser", node: fb });
      link(fa, "loser", id, "a");
      link(fb, "loser", id, "b");
      current.push(id);
    }

    for (let r = 2; r <= k - 1; r++) {
      // Drop-in round: consolation survivors vs. championship round-r losers.
      // Alternate the drop-in order each round so teams from the same part of
      // the bracket don't immediately meet again.
      cRound++;
      const dropping = winnersRounds[r - 1];
      const reversed = r % 2 === 0;
      const dropIn: number[] = [];
      for (let i = 0; i < current.length; i++) {
        const survivor = current[i];
        const dropper = dropping[reversed ? dropping.length - 1 - i : i];
        const id = addNode("consolation", cRound, i, { kind: "winner", node: survivor }, { kind: "loser", node: dropper });
        link(survivor, "winner", id, "a");
        link(dropper, "loser", id, "b");
        dropIn.push(id);
      }

      // Reduce round: pair up the drop-in winners.
      cRound++;
      const reduced: number[] = [];
      for (let i = 0; i < dropIn.length / 2; i++) {
        const fa = dropIn[2 * i];
        const fb = dropIn[2 * i + 1];
        const id = addNode("consolation", cRound, i, { kind: "winner", node: fa }, { kind: "winner", node: fb });
        link(fa, "winner", id, "a");
        link(fb, "winner", id, "b");
        reduced.push(id);
      }
      current = reduced;
    }
  }

  return pruneAndEmit(nodes, makeId);
}

/**
 * Remove matches that can never get two real teams, re-route around them,
 * and convert the remaining nodes into BracketMatch rows.
 */
function pruneAndEmit(nodes: Node[], makeId: (index: number) => string): BracketMatch[] {
  // Nodes are created in dependency order (feeders before the matches they feed).
  const liveCount: number[] = [];
  const isLive = (src: Source): boolean => {
    if (src.kind === "seed") return src.teamId !== null;
    const n = liveCount[src.node];
    // The winner exists if the feeder had at least one team.
    // The loser exists only if the feeder was a real match with two teams.
    return src.kind === "winner" ? n >= 1 : n === 2;
  };
  nodes.forEach((node, i) => {
    liveCount[i] = (isLive(node.a) ? 1 : 0) + (isLive(node.b) ? 1 : 0);
  });
  const isReal = (i: number) => liveCount[i] === 2;

  // Follow a route through pass-through matches (one live team) until we reach
  // a real match, or run out of bracket.
  const resolve = (target: { node: number; slot: Slot } | undefined): { node: number; slot: Slot } | null => {
    let t = target;
    while (t) {
      if (isReal(t.node)) return t;
      // Pass-through: the single live team "wins" automatically.
      t = nodes[t.node].next.winner;
    }
    return null;
  };

  const realIndices = nodes.map((_, i) => i).filter(isReal);

  // Initial team placement: seeds in real matches, plus teams with byes that
  // pass straight through to a later real match.
  const placed = new Map<string, string>(); // `${node}:${slot}` -> team id
  nodes.forEach((node, i) => {
    (["a", "b"] as const).forEach(slot => {
      const src = slot === "a" ? node.a : node.b;
      if (src.kind !== "seed" || src.teamId === null) return;
      const dest = isReal(i) ? { node: i, slot } : resolve(node.next.winner);
      if (dest) placed.set(`${dest.node}:${dest.slot}`, src.teamId);
    });
  });

  // Order matches roughly by when they can be played: depth in the pruned
  // graph, then championship before consolation, then position.
  const realDepth = new Map<number, number>();
  const realFeeders = new Map<number, number[]>();
  realIndices.forEach(i => {
    for (const outcome of ["winner", "loser"] as const) {
      const dest = outcome === "winner" ? resolve(nodes[i].next.winner) : resolveLoser(i);
      if (dest) {
        const list = realFeeders.get(dest.node) ?? [];
        list.push(i);
        realFeeders.set(dest.node, list);
      }
    }
  });
  function resolveLoser(i: number) {
    const loser = nodes[i].next.loser;
    return loser ? resolve(loser) : null;
  }
  realIndices.forEach(i => {
    const feeders = realFeeders.get(i) ?? [];
    realDepth.set(i, 1 + Math.max(0, ...feeders.map(f => realDepth.get(f) ?? 0)));
  });

  // Compact round numbers per bracket: round = rank of this node's original
  // round among the surviving rounds of that bracket.
  const roundMap = new Map<BracketType, Map<number, number>>();
  (["winners", "consolation"] as const).forEach(bracket => {
    const rounds = [...new Set(realIndices.filter(i => nodes[i].bracket === bracket).map(i => nodes[i].round))].sort((x, y) => x - y);
    roundMap.set(bracket, new Map(rounds.map((r, idx) => [r, idx + 1])));
  });

  const sorted = [...realIndices].sort((x, y) => {
    const dx = realDepth.get(x)!;
    const dy = realDepth.get(y)!;
    if (dx !== dy) return dx - dy;
    if (nodes[x].bracket !== nodes[y].bracket) return nodes[x].bracket === "winners" ? -1 : 1;
    if (nodes[x].round !== nodes[y].round) return nodes[x].round - nodes[y].round;
    return nodes[x].position - nodes[y].position;
  });

  const idOf = new Map<number, string>();
  sorted.forEach((i, idx) => idOf.set(i, makeId(idx)));

  // Positions within each round, 1-based.
  const positionCounter = new Map<string, number>();
  const byPosition = [...realIndices].sort((x, y) => nodes[x].position - nodes[y].position);
  const positionOf = new Map<number, number>();
  byPosition.forEach(i => {
    const key = `${nodes[i].bracket}:${nodes[i].round}`;
    const next = (positionCounter.get(key) ?? 0) + 1;
    positionCounter.set(key, next);
    positionOf.set(i, next);
  });

  return sorted.map((i, idx) => {
    const node = nodes[i];
    const winnerDest = resolve(node.next.winner);
    const loserDest = resolveLoser(i);
    return {
      id: idOf.get(i)!,
      bracket_type: node.bracket,
      round_number: roundMap.get(node.bracket)!.get(node.round)!,
      position_in_round: positionOf.get(i)!,
      match_number: idx + 1,
      team_a_id: placed.get(`${i}:a`) ?? null,
      team_b_id: placed.get(`${i}:b`) ?? null,
      next_winner_match_id: winnerDest ? idOf.get(winnerDest.node)! : null,
      next_winner_slot: winnerDest ? winnerDest.slot : null,
      next_loser_match_id: loserDest ? idOf.get(loserDest.node)! : null,
      next_loser_slot: loserDest ? loserDest.slot : null,
      is_finals: winnerDest === null,
      status: "pending" as const,
      score_a: null,
      score_b: null,
      winner_id: null,
      loser_id: null,
    };
  });
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface SlotWrite {
  matchId: string;
  column: "team_a_id" | "team_b_id";
  teamId: string | null;
}

const slotColumn = (slot: Slot): "team_a_id" | "team_b_id" => (slot === "a" ? "team_a_id" : "team_b_id");

/** Where the winner and loser of a match go next. */
export function getAdvancements(match: BracketMatch, winnerId: string, loserId: string): SlotWrite[] {
  const writes: SlotWrite[] = [];
  if (match.next_winner_match_id && match.next_winner_slot) {
    writes.push({ matchId: match.next_winner_match_id, column: slotColumn(match.next_winner_slot), teamId: winnerId });
  }
  if (match.next_loser_match_id && match.next_loser_slot) {
    writes.push({ matchId: match.next_loser_match_id, column: slotColumn(match.next_loser_slot), teamId: loserId });
  }
  return writes;
}

/** Slot writes that undo a match's advancements. */
export function getRetractions(match: BracketMatch): SlotWrite[] {
  return getAdvancements(match, "", "").map(w => ({ ...w, teamId: null }));
}

/** Matches fed by this match's result. */
export function getDownstreamMatchIds(match: BracketMatch): string[] {
  return [match.next_winner_match_id, match.next_loser_match_id].filter((id): id is string => !!id);
}

export type ResultError =
  | "not_found"
  | "missing_teams"
  | "tied"
  | "negative"
  | "downstream_started";

/** Validate scores and determine winner/loser. */
export function decideResult(
  match: Pick<BracketMatch, "team_a_id" | "team_b_id">,
  scoreA: number,
  scoreB: number,
): { winnerId: string; loserId: string } | { error: ResultError } {
  if (!match.team_a_id || !match.team_b_id) return { error: "missing_teams" };
  if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0) return { error: "negative" };
  if (scoreA === scoreB) return { error: "tied" };
  return scoreA > scoreB
    ? { winnerId: match.team_a_id, loserId: match.team_b_id }
    : { winnerId: match.team_b_id, loserId: match.team_a_id };
}

/**
 * A completed match's result can only be changed if the matches it fed into
 * haven't started yet — otherwise those games were played by the wrong teams.
 */
export function canChangeResult(match: BracketMatch, all: BracketMatch[]): boolean {
  const downstream = getDownstreamMatchIds(match);
  return all.filter(m => downstream.includes(m.id)).every(m => m.status === "pending");
}

/**
 * Record (or change) a result immutably. Used by the mock playground and tests;
 * the server action performs the same writes against the database.
 */
export function applyResult<M extends BracketMatch>(
  matches: M[],
  matchId: string,
  scoreA: number,
  scoreB: number,
): { matches: M[] } | { error: ResultError } {
  const match = matches.find(m => m.id === matchId);
  if (!match) return { error: "not_found" };
  const decided = decideResult(match, scoreA, scoreB);
  if ("error" in decided) return decided;
  if (match.status === "complete" && !canChangeResult(match, matches)) return { error: "downstream_started" };

  const writes = [
    ...(match.status === "complete" ? getRetractions(match) : []),
    ...getAdvancements(match, decided.winnerId, decided.loserId),
  ];
  return {
    matches: matches.map(m => {
      let next: M = m;
      if (m.id === matchId) {
        next = { ...next, score_a: scoreA, score_b: scoreB, winner_id: decided.winnerId, loser_id: decided.loserId, status: "complete" };
      }
      for (const w of writes) {
        if (w.matchId === m.id) next = { ...next, [w.column]: w.teamId };
      }
      return next;
    }),
  };
}

/** Clear a result immutably (inverse of applyResult). */
export function undoResult<M extends BracketMatch>(
  matches: M[],
  matchId: string,
): { matches: M[] } | { error: ResultError } {
  const match = matches.find(m => m.id === matchId);
  if (!match) return { error: "not_found" };
  if (match.status === "complete" && !canChangeResult(match, matches)) return { error: "downstream_started" };
  const writes = match.status === "complete" ? getRetractions(match) : [];
  return {
    matches: matches.map(m => {
      let next: M = m;
      if (m.id === matchId) {
        next = { ...next, score_a: null, score_b: null, winner_id: null, loser_id: null, status: "pending" };
      }
      for (const w of writes) {
        if (w.matchId === m.id) next = { ...next, [w.column]: w.teamId };
      }
      return next;
    }),
  };
}

/** Matches that have both teams and haven't finished. */
export function getPlayableMatches<M extends BracketMatch>(matches: M[]): M[] {
  return matches.filter(m => m.team_a_id && m.team_b_id && m.status !== "complete");
}

// ---------------------------------------------------------------------------
// Standings
// ---------------------------------------------------------------------------

export interface Placements {
  first: string | null;
  second: string | null;
  third: string | null;
  fourth: string | null;
}

export function getPlacements(matches: BracketMatch[]): Placements {
  const final = matches.find(m => m.bracket_type === "winners" && m.is_finals);
  const consolationFinal = matches.find(m => m.bracket_type === "consolation" && m.is_finals);
  const placements: Placements = {
    first: final?.status === "complete" ? final.winner_id : null,
    second: final?.status === "complete" ? final.loser_id : null,
    third: null,
    fourth: null,
  };
  if (consolationFinal) {
    if (consolationFinal.status === "complete") {
      placements.third = consolationFinal.winner_id;
      placements.fourth = consolationFinal.loser_id;
    }
  } else {
    // 3 teams: no consolation games, the only other championship loser is 3rd.
    const others = matches.filter(m => m.bracket_type === "winners" && !m.is_finals && m.status === "complete");
    if (others.length === 1) placements.third = others[0].loser_id;
  }
  return placements;
}

/** The tournament is over when every match has been played. */
export function isBracketComplete(matches: BracketMatch[]): boolean {
  return matches.length > 0 && matches.every(m => m.status === "complete");
}
