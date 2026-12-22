import { CornholeIcon } from "@/components/icons/cornhole-icon";

interface AuthScreenProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

/** Branded header above Clerk's sign-in / sign-up card. */
export function AuthScreen({ title, subtitle, children }: AuthScreenProps) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm mx-auto">
        <div className="text-center mb-6">
          <div className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center mx-auto mb-4">
            <CornholeIcon className="h-8 w-8 text-white/60" />
          </div>
          <h1 className="text-2xl font-bold text-white mb-2 text-balance">{title}</h1>
          <p className="text-white/60 text-sm">{subtitle}</p>
        </div>
        <div className="flex justify-center">{children}</div>
      </div>
    </div>
  );
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Where to send someone after they sign in or sign up.
 * - Invite links (?token=) always go back to the join page (`force`).
 * - Otherwise Clerk's own ?redirect_url= (added by auth.protect()) wins, then
 *   our ?redirect= if it's a same-site path, then the dashboard (`fallback`).
 */
export async function getAuthRedirects(searchParams: SearchParams) {
  const params = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const token = first(params.token);
  const redirect = first(params.redirect) ?? pathOf(first(params.redirect_url));

  const safeRedirect = redirect && redirect.startsWith("/") && !redirect.startsWith("//") ? redirect : null;
  const destination = token ? `/join-team/${encodeURIComponent(token)}` : safeRedirect ?? "/dashboard";
  const carry = token ? `?token=${encodeURIComponent(token)}` : "";

  return {
    destination,
    force: token ? destination : undefined,
    fallback: destination,
    signInUrl: `/login${carry}`,
    signUpUrl: `/signup${carry}`,
  };
}

/** Keep only the path of a full URL, so redirects can't leave the site. */
function pathOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url, "http://local");
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return undefined;
  }
}
