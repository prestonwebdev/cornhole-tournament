import { SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AuthScreen, getAuthRedirects } from "@/components/auth/auth-screen";

/**
 * Single entry point for everyone ("Get started"). Clerk's combined flow signs
 * in existing players and continues new emails straight into sign-up.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { destination, force, fallback } = await getAuthRedirects(searchParams);

  // Already signed in — skip straight to where they were headed.
  const { userId } = await auth();
  if (userId) redirect(destination);

  return (
    <AuthScreen>
      <SignIn
        routing="path"
        path="/login"
        withSignUp
        forceRedirectUrl={force}
        fallbackRedirectUrl={fallback}
        signUpForceRedirectUrl={force}
        signUpFallbackRedirectUrl={fallback}
      />
    </AuthScreen>
  );
}
