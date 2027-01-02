import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://localhost:8080";

/** Different for every deploy. Players with the app open compare it with /version to notice a new one (lib/update.ts). */
const BUILD_ID = process.env.VERCEL_DEPLOYMENT_ID || String(Date.now());

const nextConfig: NextConfig = {
  env: { BUILD_ID },
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${API_URL}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
