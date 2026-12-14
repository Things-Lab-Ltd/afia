import type { NextConfig } from "next";

// Without a domain of our own, the web app (x.vercel.app) and the API (y.onrender.com) are different
// sites, and browsers like Safari and Brave block the API's sign-in cookie as third-party: people are
// logged out on every refresh. With API_PROXY_TARGET set (the API's real address), the web app forwards
// /api and /uploads to it, so the browser only talks to one site and the cookie is first-party.
// Then set NEXT_PUBLIC_API_URL to the web app's own address. Not needed once both are on one domain.
const API_PROXY_TARGET = process.env.API_PROXY_TARGET?.replace(/\/+$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    if (!API_PROXY_TARGET) return [];
    return [
      { source: "/api/:path*", destination: `${API_PROXY_TARGET}/api/:path*` },
      { source: "/uploads/:path*", destination: `${API_PROXY_TARGET}/uploads/:path*` },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
