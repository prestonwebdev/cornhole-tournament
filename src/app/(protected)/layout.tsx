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
    <div className="min-h-screen bg-[#1a1a1a] text-white pb-20">
      <main className="px-4 py-6">
        {children}
      </main>
      <BottomNav />
      <PasskeyPrompt />
    </div>
  );
}
