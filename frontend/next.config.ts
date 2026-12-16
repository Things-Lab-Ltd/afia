import type { NextConfig } from "next";

// Without a domain of our own, the web app (x.vercel.app) and the API (y.onrender.com) are different
// sites, and browsers like Safari and Brave block the API's sign-in cookie as third-party: people are
// logged out on every refresh. With API_PROXY_TARGET set (the API's real address), the web app forwards
// /api and /uploads to it, so the browser only talks to one site and the cookie is first-party.
// Then set NEXT_PUBLIC_API_URL to the web app's own address. Not needed once both are on one domain.
const API_PROXY_TARGET = process.env.API_PROXY_TARGET?.replace(/\/+$/, "");

// Stop the build on a mistyped address instead of shipping a site that quietly calls the wrong place.
// "devapi.gaafia.ng" without https:// is read by browsers as a folder: staging.gaafia.ng/devapi.gaafia.ng/api/...
const ADDRESS_HELP = "Use the full address with https://, nothing after it, e.g. https://api.gaafia.ng";
function checkApiAddress(name: string) {
  const value = process.env[name];
  if (!value) return;
  let url: URL | null = null;
  try {
    url = new URL(value);
  } catch {
    // Reported below.
  }
  if (!url || !/^https?:$/.test(url.protocol) || url.origin !== value.replace(/\/+$/, "")) {
    throw new Error(`${name} is "${value}", which isn't a web address the site can call. ${ADDRESS_HELP}`);
  }
}
for (const name of ["NEXT_PUBLIC_API_URL", "API_PROXY_TARGET", "INTERNAL_API_URL"]) checkApiAddress(name);

const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
if (rootDomain && !/^[a-z0-9.-]+(:\d+)?$/i.test(rootDomain)) {
  throw new Error(`NEXT_PUBLIC_ROOT_DOMAIN is "${rootDomain}". Use the bare domain, without https:// or a slash, e.g. gaafia.ng`);
}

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
