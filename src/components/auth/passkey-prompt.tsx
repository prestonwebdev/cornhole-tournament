"use client";

import { useEffect, useState } from "react";
import { useSession, useUser } from "@clerk/nextjs";
import { isClerkRuntimeError } from "@clerk/nextjs/errors";
import { Fingerprint, Loader2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useToast } from "@/components/ui/use-toast";

/**
 * After someone signs up or signs in, offer to save a passkey (Face ID,
 * Touch ID, phone or security key) so next time they can sign in without a
 * password or email code.
 *
 * Shown once per sign-in session, only when the browser supports passkeys and
 * the user doesn't already have one. "Not now" hides it until the next sign-in.
 */
export function PasskeyPrompt() {
  const { user, isLoaded } = useUser();
  const { session } = useSession();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dismissKey = session ? `passkey-prompt-dismissed:${session.id}` : null;

  useEffect(() => {
    if (!isLoaded || !user || !dismissKey) return;
    if (user.passkeys.length > 0) return;
    if (!canCreatePasskeys()) return;
    if (localStorage.getItem(dismissKey)) return;

    // Let the page settle before sliding the sheet up.
    const timer = setTimeout(() => setOpen(true), 800);
    return () => clearTimeout(timer);
  }, [isLoaded, user, dismissKey]);

  const dismiss = () => {
    if (dismissKey) localStorage.setItem(dismissKey, "1");
    setOpen(false);
  };

  const createPasskey = async () => {
    if (!user) return;
    setSaving(true);
    setError(null);
    try {
      await user.createPasskey();
      if (dismissKey) localStorage.setItem(dismissKey, "1");
      setOpen(false);
      toast({ title: "Passkey saved", description: "Next time, sign in with one tap." });
    } catch (err) {
      // Closing the browser's passkey dialog isn't an error worth showing.
      const cancelled =
        (isClerkRuntimeError(err) && err.code === "passkey_registration_cancelled") ||
        (err instanceof DOMException && err.name === "NotAllowedError");
      // Shown inside the sheet — a toast would be hidden behind it.
      if (!cancelled) {
        setError("Couldn't save a passkey on this device. You can still sign in with Google or an email code.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={next => (next ? setOpen(true) : dismiss())}>
      <SheetContent side="bottom" className="pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="max-w-sm mx-auto text-center space-y-5">
          <div className="w-14 h-14 rounded-full bg-white/10 flex items-center justify-center mx-auto">
            <Fingerprint className="h-7 w-7 text-white" aria-hidden />
          </div>
          <div className="space-y-2">
            <SheetTitle className="text-xl font-semibold text-white text-balance">
              Sign in faster next time
            </SheetTitle>
            <SheetDescription className="text-sm text-white/60 text-pretty">
              Save a passkey and sign in with Face ID, Touch ID or your phone. No password or email code needed.
            </SheetDescription>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-400 text-pretty">
              {error}
            </p>
          )}
          <div className="space-y-2">
            <button
              onClick={createPasskey}
              disabled={saving}
              className="w-full py-3.5 bg-white text-[#1a1a1a] rounded-xl font-medium flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition-transform"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {saving ? "Saving…" : "Set up passkey"}
            </button>
            <button
              onClick={dismiss}
              disabled={saving}
              className="w-full py-3 text-sm text-white/60 hover:text-white transition-colors"
            >
              Not now
            </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Same check Clerk makes before creating a passkey (WebAuthn available and not
 * an automated browser), so we never offer something that will fail.
 */
function canCreatePasskeys(): boolean {
  if (typeof window === "undefined") return false;
  return typeof window.PublicKeyCredential === "function" && !navigator.webdriver;
}
