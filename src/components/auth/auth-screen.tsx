/** Centers Clerk's sign-in card; the card carries the logo and heading. */
export function AuthScreen({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm mx-auto flex justify-center">{children}</div>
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
  return {
    destination,
    force: token ? destination : undefined,
    fallback: destination,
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
