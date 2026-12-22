"use server";

import { createDb } from "@/lib/supabase/server";
import { getAuthUser } from "@/lib/auth";
import type { Team } from "@/lib/types/database";

// Sign-up, sign-in and sign-out are handled by Clerk (see /login, /signup
// and the SignOutButton). These helpers only read the player's profile.

// Profile with team relation
export type ProfileWithTeam = {
  id: string;
  email: string;
  display_name: string | null;
  is_admin: boolean;
  team_id: string | null;
  created_at: string;
  updated_at: string;
  team: Team | null;
};

/** The signed-in player's profile, or null when signed out. */
export async function getUser() {
  return getAuthUser();
}

export async function getProfile(): Promise<ProfileWithTeam | null> {
  const user = await getAuthUser();
  if (!user) return null;

  const db = createDb();
  const { data: profile } = await db
    .from("profiles")
    .select("*, team:teams!profiles_team_id_fkey(*)")
    .eq("id", user.id)
    .single();

  if (!profile) return null;

  const profileData = profile as unknown as ProfileWithTeam;

  // Always ensure display_name has a value for UI display
  if (!profileData.display_name) {
    profileData.display_name = profileData.email?.split("@")[0] || null;
  }

  return profileData;
}
