import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Client router cache: revisiting a tab within 30s is instant (no reload).
    // `static` also covers the bottom nav's full prefetches (prefetch={true});
    // the 300s default is too stale for live scores, 30s is the minimum.
    // Your own changes always show immediately (server actions revalidate).
    staleTimes: {
      dynamic: 30,
      static: 30,
    },
  },
};

export default nextConfig;
