import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";

/**
 * Server-only Supabase client.
 *
 * Sign-in is handled by Clerk, so Supabase is used purely as a database. This
 * client uses the Supabase secret key (sb_secret_…, the replacement for the
 * legacy service_role key) and bypasses row-level security — every
 * server action must check permissions itself (see getAuthUser in
 * src/lib/auth.ts) before reading or writing on a user's behalf.
 *
 * The "server-only" import makes the build fail if this is ever pulled into
 * browser code, so the service role key can't leak.
 */
export function createDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // SUPABASE_SERVICE_ROLE_KEY is accepted for older setups.
  const secretKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secretKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY — see .env.local.example");
  }

  return createClient<Database>(
    url,
    secretKey,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}
