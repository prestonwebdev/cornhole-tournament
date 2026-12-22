import { redirect } from "next/navigation";

/**
 * Sign-up now happens in the combined flow on /login. Keep old /signup links
 * (and invite links with ?token=) working by forwarding them there.
 */
export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : value ? [value] : []) params.append(key, v);
  }
  const query = params.toString();
  redirect(query ? `/login?${query}` : "/login");
}
