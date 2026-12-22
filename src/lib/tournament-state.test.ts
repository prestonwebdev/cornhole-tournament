import { describe, expect, it } from "vitest";
import { canPlayMatches, isTournamentLive } from "./tournament-state";

const now = Date.parse("2026-12-30T18:00:00Z");

describe("tournament lifecycle", () => {
  it("is live only once a start time is set and has arrived", () => {
    expect(isTournamentLive(null, now)).toBe(false);
    expect(isTournamentLive(undefined, now)).toBe(false);
    expect(isTournamentLive("2026-12-30T17:59:00Z", now)).toBe(true);
    expect(isTournamentLive("2026-12-30T18:00:00Z", now)).toBe(true);
    expect(isTournamentLive("2026-12-31T09:00:00Z", now)).toBe(false); // scheduled
    expect(isTournamentLive("not a date", now)).toBe(false);
  });

  it("lets players play only once live; admins anytime", () => {
    expect(canPlayMatches({ isAdmin: false, eventDate: null }, now)).toBe(false);
    expect(canPlayMatches({ isAdmin: false, eventDate: "2026-12-31T09:00:00Z" }, now)).toBe(false);
    expect(canPlayMatches({ isAdmin: false, eventDate: "2026-12-30T12:00:00Z" }, now)).toBe(true);
    expect(canPlayMatches({ isAdmin: true, eventDate: null }, now)).toBe(true);
  });
});
