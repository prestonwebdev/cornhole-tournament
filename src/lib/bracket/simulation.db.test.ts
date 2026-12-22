/**
 * Full tournament simulation against the real Supabase database.
 *
 *   npm run simulate
 *
 * For every team count from 8 to 30 it registers fake teams, generates the
 * bracket, and plays every match through the same functions the app's server
 * actions use (src/lib/bracket/db.ts) — including players starting matches,
 * double-submitted scores, admin score corrections and resets — until 1st
 * through 4th place are decided. Everything it creates is deleted afterwards.
 *
 * Safety: refuses to run if the database has any real teams or matches.
 * Skipped by `npm test` (needs RUN_DB_SIMULATION=1 and .env.local).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";
import { clearMatchResult, recordMatchResult, syncBracket, type Db } from "./db";
import { buildBracket, getPlacements, type BracketMatch } from "./engine";

const ENABLED = process.env.RUN_DB_SIMULATION === "1";
const TEAM_COUNTS = Array.from({ length: 23 }, (_, i) => i + 8); // 8..30
const SIM = "sim-"; // marker for everything this test creates

const TEAM_NAMES = [
  "Corn Stars", "Hole in One", "Bag Daddies", "Toss Bosses", "Board Certified",
  "The Corntenders", "Sack Attack", "Kernel Sanders", "Maize Madness", "Husker Heroes",
  "Bag Raiders", "Corn Dawgs", "Toss Masters", "Hole Lotta Fun", "Bean Bag Bandits",
  "Cornucopia", "The Bag End", "Corn Fed", "Toss It Up", "Board Warriors",
  "Sack Masters", "Corn Crushers", "Hole Patrol", "Bag Ballers", "Toss Dynasty",
  "Corn Nation", "Board Dominators", "Sack City", "Hole Hunters", "Bag Brigade",
];

type Row = BracketMatch & { tournament_id: string };

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe.skipIf(!ENABLED)("tournament simulation (real database)", () => {
  let db: Db;
  let tournamentId: string;
  const summary: string[] = [];

  beforeAll(async () => {
    process.loadEnvFile(".env.local");
    db = createClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
      (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)!.trim(),
      { auth: { persistSession: false } },
    );

    const { data: t } = await db.from("tournament").select("id").single();
    if (!t) throw new Error("Tournament row not found");
    tournamentId = (t as unknown as { id: string }).id;

    await cleanup();
    const { count: realTeams } = await db.from("teams").select("*", { count: "exact", head: true });
    const { count: realMatches } = await db.from("matches").select("*", { count: "exact", head: true });
    if (realTeams || realMatches) {
      throw new Error(
        `Refusing to simulate: database has ${realTeams} real teams and ${realMatches} matches. ` +
          "The simulation needs an empty bracket so it doesn't touch real data.",
      );
    }
  });

  afterAll(async () => {
    if (!db) return;
    await cleanup();
    console.log(["", "Simulation results", ...summary].join("\n"));
  });

  async function cleanup() {
    await db.from("matches").delete().eq("tournament_id", tournamentId);
    await db.from("profiles").update({ team_id: null } as never).like("email", `${SIM}%`);
    await db.from("teams").delete().like("invite_token", `${SIM}%`);
    await db.from("profiles").delete().like("email", `${SIM}%`);
  }

  async function loadMatches(): Promise<Row[]> {
    const { data, error } = await db.from("matches").select("*").eq("tournament_id", tournamentId);
    if (error) throw error;
    return data as unknown as Row[];
  }

  it("preview bracket updates as teams sign up, then locks when the tournament starts", async () => {
    const { data: t } = await db.from("tournament").select("event_date").single();
    const originalEventDate = (t as unknown as { event_date: string | null }).event_date;
    const setEventDate = (value: string | null) =>
      db.from("tournament").update({ event_date: value } as never).eq("id", tournamentId);
    const minutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

    let made = 0;
    async function addTeam(full = true) {
      const i = made++;
      const emails = [`${SIM}preview-${i}-a@example.test`, `${SIM}preview-${i}-b@example.test`];
      const { data: ps, error: pErr } = await db
        .from("profiles")
        .insert(emails.map(email => ({ email, display_name: email })) as never)
        .select("id");
      if (pErr) throw new Error(`profile insert failed: ${pErr.message}`);
      const [p1, p2] = (ps as { id: string }[]).map(p => p.id);
      const { data: team, error: tErr } = await db
        .from("teams")
        .insert({ name: `Preview Team ${i}`, player1_id: p1, player2_id: full ? p2 : null, invite_token: `${SIM}preview-${i}` } as never)
        .select("id")
        .single();
      if (tErr) throw new Error(`team insert failed: ${tErr.message}`);
      return (team as unknown as { id: string }).id;
    }
    const placedTeams = (ms: Row[]) => ms.flatMap(m => [m.team_a_id, m.team_b_id]).filter(Boolean);

    try {
      await setEventDate(null);
      const fullTeams: string[] = [];

      // Teams sign up one at a time; each signup re-syncs like the app does.
      for (let n = 1; n <= 10; n++) {
        fullTeams.push(await addTeam());
        const result = await syncBracket(db, { force: false });
        expect(result).toMatchObject({ success: true });
        const ms = await loadMatches();
        if (n < 2) {
          expect(ms).toHaveLength(0);
          continue;
        }
        expect(ms).toHaveLength(buildBracket(fullTeams.map(id => ({ id }))).length);
        // every full team appears exactly once
        expect(new Set(placedTeams(ms))).toEqual(new Set(fullTeams));
        expect(placedTeams(ms)).toHaveLength(n);
      }

      // A team still waiting for a partner isn't in the bracket.
      const snapshot = (await loadMatches()).map(m => m.id).sort();
      await addTeam(false);
      expect(await syncBracket(db, { force: false })).toMatchObject({ alreadyExists: true });
      expect((await loadMatches()).map(m => m.id).sort()).toEqual(snapshot);

      // Scheduled for later: still a preview, so new teams still update it.
      await setEventDate(minutes(60));
      fullTeams.push(await addTeam());
      await syncBracket(db, { force: false });
      expect(new Set(placedTeams(await loadMatches()))).toEqual(new Set(fullTeams));

      // Admin starts the tournament: bracket locks, late teams don't reshuffle it.
      await setEventDate(minutes(-1));
      const locked = (await loadMatches()).map(m => m.id).sort();
      await addTeam();
      const lockedResult = await syncBracket(db, { force: false });
      expect(lockedResult).toMatchObject({ warning: expect.stringMatching(/locked/i) });
      expect((await loadMatches()).map(m => m.id).sort()).toEqual(locked);

      // Stopped again, but a match already started: still never rebuilt.
      await setEventDate(null);
      const first = (await loadMatches()).find(m => m.team_a_id && m.team_b_id)!;
      await db.from("matches").update({ status: "in_progress" } as never).eq("id", first.id);
      await addTeam();
      expect(await syncBracket(db, { force: false })).toMatchObject({ warning: expect.stringMatching(/started/i) });
      expect((await loadMatches()).map(m => m.id).sort()).toEqual(locked);

      summary.push(`Preview: rebuilt for 2–11 teams as they signed up, ignored the half-formed team, locked once live (${locked.length} matches)`);
    } finally {
      await setEventDate(originalEventDate);
      await cleanup();
    }
  }, 300_000);

  it.each(TEAM_COUNTS)("%i teams: plays to completion and crowns 1st–4th", async n => {
    const random = rng(n * 7919);
    const stats = { started: 0, doubleSubmits: 0, corrections: 0, resets: 0, blockedEdits: 0 };

    // --- Register n teams of two players each ---------------------------
    const players = Array.from({ length: n * 2 }, (_, i) => ({
      email: `${SIM}${n}-${i}@example.test`,
      display_name: `Sim Player ${i + 1}`,
    }));
    const { data: profiles, error: pErr } = await db.from("profiles").insert(players as never).select("id, email");
    expect(pErr).toBeNull();
    const byEmail = new Map((profiles as { id: string; email: string }[]).map(p => [p.email, p.id]));

    // Messy seeding on purpose: some unseeded, one duplicate seed.
    const teams = Array.from({ length: n }, (_, i) => ({
      name: TEAM_NAMES[i % TEAM_NAMES.length] + (i >= TEAM_NAMES.length ? ` ${i}` : ""),
      player1_id: byEmail.get(`${SIM}${n}-${2 * i}@example.test`),
      player2_id: byEmail.get(`${SIM}${n}-${2 * i + 1}@example.test`),
      invite_token: `${SIM}${n}-${i}`,
      seed_number: i % 5 === 4 ? null : i === 1 ? 1 : i + 1,
    }));
    const { data: teamRows, error: tErr } = await db.from("teams").insert(teams as never).select("id, name");
    expect(tErr).toBeNull();
    const teamName = new Map((teamRows as { id: string; name: string }[]).map(t => [t.id, t.name]));

    // --- Generate the bracket (same path as the admin "Generate" button) --
    const generated = await syncBracket(db, { force: true });
    expect(generated).toMatchObject({ success: true });
    const expectedMatches = buildBracket(teams.map((_, i) => ({ id: String(i) }))).length;
    expect((generated as { matchCount: number }).matchCount).toBe(expectedMatches);

    // Re-syncing with the same teams must not rebuild.
    expect(await syncBracket(db, { force: false })).toMatchObject({ alreadyExists: true });

    // --- Play it out --------------------------------------------------------
    const games = new Map<string, number>();
    for (let step = 0; step < expectedMatches * 3; step++) {
      const matches = await loadMatches();

      // A team must never be waiting in two unfinished matches at once.
      const waiting = matches
        .filter(m => m.status !== "complete")
        .flatMap(m => [m.team_a_id, m.team_b_id])
        .filter(Boolean);
      expect(new Set(waiting).size, "team booked into two matches").toBe(waiting.length);
      for (const m of matches) {
        if (m.team_a_id && m.team_b_id) expect(m.team_a_id).not.toBe(m.team_b_id);
      }

      const unplayed = matches.filter(m => m.status !== "complete");
      if (unplayed.length === 0) break;
      const playable = unplayed.filter(m => m.team_a_id && m.team_b_id);
      // Last year's bug: matches left to play but none can be played.
      expect(playable.length, `stuck with ${unplayed.length} unplayed matches`).toBeGreaterThan(0);

      let match = playable[Math.floor(random() * playable.length)];

      // Sometimes players tap "Start match" first.
      if (random() < 0.3) {
        await db.from("matches").update({ status: "in_progress", started_at: new Date().toISOString() } as never).eq("id", match.id);
        match = { ...match, status: "in_progress" };
        stats.started++;
      }

      const aWins = random() < 0.5;
      const loserScore = Math.floor(random() * 21);
      let scoreA = aWins ? 21 : loserScore;
      let scoreB = aWins ? loserScore : 21;

      const roll = random();
      if (roll < 0.06) {
        // Both teams submit at the same moment: exactly one may count.
        const [r1, r2] = await Promise.all([
          recordMatchResult(db, match, scoreA, scoreB, { allowCorrection: false }),
          recordMatchResult(db, match, scoreA, scoreB, { allowCorrection: false }),
        ]);
        expect([r1, r2].filter(r => !("error" in r))).toHaveLength(1);
        stats.doubleSubmits++;
      } else {
        const r = await recordMatchResult(db, match, scoreA, scoreB, { allowCorrection: false });
        expect(r, JSON.stringify(r)).not.toHaveProperty("error");
      }

      if (roll >= 0.06 && roll < 0.12) {
        // Admin notices a typo and flips the result.
        const fresh = (await loadMatches()).find(m => m.id === match.id)!;
        [scoreA, scoreB] = [scoreB, scoreA];
        const r = await recordMatchResult(db, fresh, scoreA, scoreB, { allowCorrection: true });
        expect(r, JSON.stringify(r)).not.toHaveProperty("error");
        stats.corrections++;
      } else if (roll >= 0.12 && roll < 0.16) {
        // Admin clears the score, then it's entered again.
        const fresh = (await loadMatches()).find(m => m.id === match.id)!;
        expect(await clearMatchResult(db, fresh)).toEqual({ success: true });
        const again = (await loadMatches()).find(m => m.id === match.id)!;
        const r = await recordMatchResult(db, again, scoreA, scoreB, { allowCorrection: false });
        expect(r, JSON.stringify(r)).not.toHaveProperty("error");
        stats.resets++;
      } else if (roll >= 0.16 && roll < 0.22) {
        // Editing an old result whose next match is already underway must be refused.
        const all = await loadMatches();
        const old = all.find(
          m => m.status === "complete" &&
            all.some(d => (d.id === m.next_winner_match_id || d.id === m.next_loser_match_id) && d.status !== "pending"),
        );
        if (old) {
          const r = await recordMatchResult(db, old, old.score_b!, old.score_a!, { allowCorrection: true });
          expect(r).toHaveProperty("error");
          expect(await clearMatchResult(db, old)).toHaveProperty("error");
          stats.blockedEdits++;
        }
      }

      for (const id of [match.team_a_id!, match.team_b_id!]) games.set(id, (games.get(id) ?? 0) + 1);
    }

    // --- Final standings -----------------------------------------------------
    const final = await loadMatches();
    expect(final.every(m => m.status === "complete"), "every match played").toBe(true);
    expect(final).toHaveLength(expectedMatches);

    const p = getPlacements(final);
    const podium = [p.first, p.second, p.third, p.fourth];
    podium.forEach(id => expect(id).toBeTruthy());
    expect(new Set(podium).size).toBe(4);

    // Everyone plays at least twice; nobody plays an absurd number of games.
    const bracketSize = 2 ** Math.ceil(Math.log2(n));
    const maxGames = 2 * Math.log2(bracketSize) - 2;
    expect(games.size).toBe(n);
    for (const [id, count] of games) {
      expect(count, `${teamName.get(id)} games`).toBeGreaterThanOrEqual(2);
      expect(count, `${teamName.get(id)} games`).toBeLessThanOrEqual(maxGames);
    }

    const counts = [...games.values()];
    summary.push(
      `${String(n).padStart(2)} teams · ${String(final.length).padStart(2)} matches · ` +
        `games/team ${Math.min(...counts)}–${Math.max(...counts)} · ` +
        `🥇 ${teamName.get(p.first!)} · 🥈 ${teamName.get(p.second!)} · 🥉 ${teamName.get(p.third!)} · 4th ${teamName.get(p.fourth!)} · ` +
        `edge cases: ${stats.started} started, ${stats.doubleSubmits} double-submits, ${stats.corrections} corrections, ${stats.resets} resets, ${stats.blockedEdits} blocked edits`,
    );

    await cleanup();
  }, 600_000);
});
