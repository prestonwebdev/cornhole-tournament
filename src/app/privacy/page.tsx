import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy Policy · Copperbend Cornhole Tournament",
  description: "What the Copperbend Cornhole Tournament app collects and how it's used.",
};

const EFFECTIVE_DATE = "December 22, 2026";

export default function PrivacyPage() {
  return (
    <div className="min-h-dvh bg-[#1a1a1a] text-white/80 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="max-w-2xl mx-auto px-5 space-y-8">
        <Link href="/" className="inline-flex items-center gap-1 text-sm text-white/60 hover:text-white">
          <ChevronLeft className="h-4 w-4" aria-hidden />
          Home
        </Link>

        <header className="space-y-2">
          <h1 className="text-2xl font-bold text-white text-balance">Privacy Policy</h1>
          <p className="text-sm text-white/50">Effective {EFFECTIVE_DATE}</p>
          <p className="text-pretty">
            The Copperbend Cornhole Tournament app is run by volunteers to organize a once-a-year community
            cornhole tournament. This page explains what we collect and why. We keep it to the minimum
            needed to run the tournament.
          </p>
        </header>

        <Section title="What we collect">
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong className="text-white">Account details:</strong> your first and last name and email
              address. If you sign in with Google, Google shares your name, email address, and profile
              picture with us.
            </li>
            <li>
              <strong className="text-white">Tournament details:</strong> the team you create or join, your
              teammate, and match results.
            </li>
            <li>
              <strong className="text-white">Passkeys (optional):</strong> if you save a passkey, only a
              public key is stored. Your Face ID, Touch ID, or fingerprint never leaves your device.
            </li>
          </ul>
        </Section>

        <Section title="How we use it">
          <p>
            Only to run the tournament: signing you in, setting up teams, building the bracket, and showing
            scores and standings. We don&apos;t sell your information, show ads, or use it for marketing.
          </p>
        </Section>

        <Section title="Who can see it">
          <p>
            Other signed-in players can see your name, your team, and match results. Tournament organizers
            can also see the email address on your account so they can reach you about the event.
          </p>
        </Section>

        <Section title="Services we use">
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong className="text-white">Clerk</strong> handles sign-in and stores your account details.
            </li>
            <li>
              <strong className="text-white">Supabase</strong> stores teams and match results.
            </li>
            <li>
              <strong className="text-white">Vercel</strong> hosts the website.
            </li>
            <li>
              <strong className="text-white">Google</strong> is used only if you choose &ldquo;Continue with
              Google.&rdquo;
            </li>
          </ul>
          <p>These services process data on our behalf to provide the app.</p>
        </Section>

        <Section title="Cookies">
          <p>We use cookies only to keep you signed in. There are no advertising or tracking cookies.</p>
        </Section>

        <Section title="How long we keep it">
          <p>
            Teams, matches, and player profiles are cleared before each new season. You can ask us to
            delete your account at any time.
          </p>
        </Section>

        <Section title="Your choices">
          <p>
            Signing in with Google or saving a passkey is optional. To correct your details, remove a
            passkey, or delete your account and data, ask a tournament organizer and we&apos;ll take care of
            it promptly.
          </p>
        </Section>

        <Section title="Changes">
          <p>If this policy changes, we&apos;ll update the date at the top of this page.</p>
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 text-pretty leading-relaxed">
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      {children}
    </section>
  );
}
