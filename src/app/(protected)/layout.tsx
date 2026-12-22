import { auth } from "@clerk/nextjs/server";
import { BottomNav } from "@/components/layout/bottom-nav";
import { PasskeyPrompt } from "@/components/auth/passkey-prompt";

// Every page here is per-user, so always render on request.
export const dynamic = "force-dynamic";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Signed-out visitors are sent to /login and brought back afterwards.
  await auth.protect();

  return (
    <div className="min-h-dvh bg-[#1a1a1a] text-white pt-safe pb-[calc(5rem+env(safe-area-inset-bottom,0px))]">
      <main className="px-4 py-6">
        {children}
      </main>
      <BottomNav />
      <PasskeyPrompt />
    </div>
  );
}
