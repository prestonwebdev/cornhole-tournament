import { clerkMiddleware } from "@clerk/nextjs/server";

// Makes the Clerk session available to auth() everywhere. Access control
// lives next to the data instead of in URL patterns here:
//   - pages:   src/app/(protected)/layout.tsx calls auth.protect()
//   - actions: every server action checks getAuthUser() (src/lib/auth.ts)
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next.js internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
    // Clerk's Frontend API proxy. With a production key on *.vercel.app, Clerk
    // loads its scripts from /__clerk/... on this domain; those paths end in
    // .js, so the static-file exclusion above would otherwise skip them (404).
    "/__clerk/(.*)",
  ],
};
