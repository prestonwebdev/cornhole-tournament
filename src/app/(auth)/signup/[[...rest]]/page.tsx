import { SignUp } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AuthScreen, getAuthRedirects } from "@/components/auth/auth-screen";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { destination, force, fallback, signInUrl } = await getAuthRedirects(searchParams);

  // Already signed in — skip straight to where they were headed.
  const { userId } = await auth();
  if (userId) redirect(destination);

  return (
    <AuthScreen title="Join the tournament" subtitle="Create an account to sign up your team">
      <SignUp
        routing="path"
        path="/signup"
        signInUrl={signInUrl}
        forceRedirectUrl={force}
        fallbackRedirectUrl={fallback}
        signInForceRedirectUrl={force}
        signInFallbackRedirectUrl={fallback}
      />
    </AuthScreen>
  );
}
