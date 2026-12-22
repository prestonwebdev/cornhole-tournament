"use client";

import { useEffect, useState } from "react";
import { useSession, useUser } from "@clerk/nextjs";
import { isClerkAPIResponseError, isClerkRuntimeError } from "@clerk/nextjs/errors";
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
      const failure = describePasskeyError(err);
      // Closing the browser's passkey dialog isn't an error worth showing.
      if (failure.cancelled) return;
      // Keep the real cause visible for debugging (browser dev tools).
      console.error("[passkey] couldn't create passkey:", failure.code, err);
      // Shown inside the sheet — a toast would be hidden behind it.
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={next => (next ? setOpen(true) : dismiss())}>
      <SheetContent side="bottom">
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

const FALLBACK = "You can still sign in with Google or an email code.";

/**
 * Turn whatever createPasskey() threw into a message a player can act on,
 * plus a short code for debugging. Errors come from three places: Clerk's API
 * (e.g. needs a fresh sign-in), Clerk's client (e.g. cancelled), or the
 * browser's WebAuthn call (DOMException).
 */
function describePasskeyError(err: unknown): { cancelled: boolean; code: string; message: string } {
  if (isClerkAPIResponseError(err)) {
    const code = err.errors[0]?.code ?? "api_error";
    if (code === "session_reverification_required") {
      return { cancelled: false, code, message: `For security, sign out and back in, then try again. ${FALLBACK}` };
    }
    const detail = err.errors[0]?.longMessage ?? err.errors[0]?.message;
    return { cancelled: false, code, message: `Couldn't save a passkey${detail ? `: ${detail}` : "."} ${FALLBACK}` };
  }
  if (isClerkRuntimeError(err)) {
    if (err.code === "passkey_registration_cancelled" || err.code === "passkey_operation_aborted") {
      return { cancelled: true, code: err.code, message: "" };
    }
    if (err.code === "passkey_already_exists") {
      return {
        cancelled: false,
        code: err.code,
        message: `This device already has a passkey saved for this site, and your password manager won't add another. ${FALLBACK}`,
      };
    }
    if (err.code === "passkey_pa_not_supported") {
      return {
        cancelled: false,
        code: err.code,
        message: `This device needs Face ID, Touch ID or Windows Hello to save a passkey. ${FALLBACK}`,
      };
    }
    return { cancelled: false, code: err.code, message: `Couldn't save a passkey (${err.code}). ${FALLBACK}` };
  }
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError" || err.name === "AbortError") return { cancelled: true, code: err.name, message: "" };
    if (err.name === "InvalidStateError") {
      return {
        cancelled: false,
        code: err.name,
        message: `Your password manager already has a passkey for this site and won't add another. ${FALLBACK}`,
      };
    }
    return { cancelled: false, code: err.name, message: `Couldn't save a passkey (${err.name}). ${FALLBACK}` };
  }
  return { cancelled: false, code: "unknown", message: `Couldn't save a passkey on this device. ${FALLBACK}` };
}
