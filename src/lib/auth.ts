import "server-only";
import { cache } from "react";
import { auth, currentUser } from "@clerk/nextjs/server";
import { createDb } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types/database";

/**
 * The signed-in player, as their row in `profiles`.
 *
 * Clerk owns sign-in; `profiles` owns everything tournament-related (team,
 * admin flag). `profile.id` is the UUID used by teams.player1_id/player2_id,
 * so the rest of the app keeps working with the same ids as before.
 *
 * The first time a Clerk user shows up, a profile row is created for them.
 * Cached per request, so calling it from several places is free.
 */
export const getAuthUser = cache(async (): Promise<Profile | null> => {
  const { userId } = await auth();
  if (!userId) return null;

  const db = createDb();

  const { data: existing } = await db
    .from("profiles")
    .select("*")
    .eq("clerk_user_id", userId)
    .maybeSingle();
  if (existing) return existing as Profile;

  // First visit: create the profile from the Clerk account.
  const clerkUser = await currentUser();
  if (!clerkUser) return null;

  const email = clerkUser.primaryEmailAddress?.emailAddress ?? "";
  const { data: created, error } = await db
    .from("profiles")
    .upsert(
      {
        clerk_user_id: userId,
        email,
        display_name: displayNameFor(clerkUser, email),
      } as never,
      // Two requests racing on first sign-in both land on the same row.
      { onConflict: "clerk_user_id", ignoreDuplicates: true }
    )
    .select("*")
    .maybeSingle();

  if (created) return created as Profile;
  if (error) throw new Error(`Failed to create profile: ${error.message}`);

  // ignoreDuplicates returns no row when the other request won the race.
  const { data: raced } = await db
    .from("profiles")
    .select("*")
    .eq("clerk_user_id", userId)
    .maybeSingle();
  return (raced as Profile | null) ?? null;
});

function displayNameFor(
  user: { firstName: string | null; lastName: string | null; username: string | null },
  email: string
): string | null {
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  return fullName || user.username || email.split("@")[0] || null;
}
