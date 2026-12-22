import type { Appearance } from "@clerk/ui";
import { dark } from "@clerk/ui/themes";
import type { LocalizationResource } from "@clerk/nextjs/types";

/**
 * Look and copy for Clerk's sign-in card, so it matches the app and carries
 * our own heading instead of Clerk's generic one.
 *
 * /login uses Clerk's combined "sign in or sign up" flow: existing players
 * sign in, new emails continue straight into account creation in the same
 * card, so there's a single "Get started" entry point.
 */
export const clerkAppearance = {
  theme: dark,
  options: {
    // Sit flat on the page: no card border, shadow, radius or footer panel.
    elevation: "flush",
    logoImageUrl: "/cornhole-icon.svg",
    logoPlacement: "inside",
    logoLinkUrl: "/",
  },
  variables: {
    colorPrimary: "#ffffff",
    colorPrimaryForeground: "#1a1a1a",
    colorBackground: "#232323",
    colorInput: "rgba(255, 255, 255, 0.05)",
    borderRadius: "0.75rem",
  },
  elements: {
    // Inline styles: Clerk's own CSS outranks utility classes here.
    logoBox: { height: "3rem", justifyContent: "center" },
    logoImage: { height: "3rem", width: "auto" },
  },
} satisfies Appearance;

export const clerkLocalization = {
  signIn: {
    start: {
      // Combined sign-in-or-up (the /login page)
      titleCombined: "Ready to play some cornhole?",
      subtitleCombined: "Log in or create an account to get started",
      // Plain sign-in (fallback)
      title: "Ready to play some cornhole?",
      subtitle: "Log in to get started",
    },
  },
  signUp: {
    // New players land here after entering an email that isn't registered yet
    continue: {
      title: "Join the tournament",
      subtitle: "Add your name to sign up your team",
    },
    start: {
      title: "Join the tournament",
      subtitle: "Create an account to sign up your team",
    },
  },
} satisfies LocalizationResource;
