/**
 * Tournament lifecycle, shared by server actions, pages and tests.
 *
 * - Before the admin starts the tournament, every signed-in player can see the
 *   bracket as a read-only preview that reshuffles as teams form.
 * - Once it's live (Start Tournament, or a scheduled start time has passed),
 *   the bracket is locked and players can start and score their matches.
 */

/** Live once a start time is set and has arrived. */
export function isTournamentLive(eventDate: string | null | undefined, now: number = Date.now()): boolean {
  if (!eventDate) return false;
  const start = new Date(eventDate).getTime();
  return Number.isFinite(start) && start <= now;
}

/** Admins can always run matches (e.g. to test); players only once it's live. */
export function canPlayMatches(
  { isAdmin, eventDate }: { isAdmin: boolean; eventDate: string | null | undefined },
  now: number = Date.now(),
): boolean {
  return isAdmin || isTournamentLive(eventDate, now);
}
