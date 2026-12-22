import { SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { AuthScreen, getAuthRedirects } from "@/components/auth/auth-screen";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { destination, force, fallback, signUpUrl } = await getAuthRedirects(searchParams);

  // Already signed in — skip straight to where they were headed.
  const { userId } = await auth();
  if (userId) redirect(destination);

  return (
    <AuthScreen title="Ready to play some cornhole?" subtitle="Log in to get started">
      <SignIn
        routing="path"
        path="/login"
        signUpUrl={signUpUrl}
        forceRedirectUrl={force}
        fallbackRedirectUrl={fallback}
        signUpForceRedirectUrl={force}
        signUpFallbackRedirectUrl={fallback}
      />
    </AuthScreen>
  );
}
