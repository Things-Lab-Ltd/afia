export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/+$/, "");
// For server-side reads only (link previews, the home page): the API directly, not through the web
// app's own /api forwarding. Private settings are empty in the browser, so don't use this there.
export const SERVER_API_URL = (process.env.INTERNAL_API_URL || process.env.API_PROXY_TARGET || API_URL).replace(/\/+$/, "");

// Storefronts live at <subdomain>.<ROOT_DOMAIN>. In dev, name.localhost:3000 works in every browser.
export const ROOT_DOMAIN = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000";
const STORE_PROTOCOL = ROOT_DOMAIN.startsWith("localhost") ? "http" : "https";

// Store links as <username>.<root domain> (needs our own domain with wildcard DNS), or, when
// NEXT_PUBLIC_STORE_SUBDOMAINS=false (e.g. on a free *.vercel.app address), <root domain>/store/<username>.
// Must match the backend's STORE_SUBDOMAINS.
export const STORE_SUBDOMAINS = process.env.NEXT_PUBLIC_STORE_SUBDOMAINS !== "false";

// A username's store link without "https://", for showing: "adafabrics.afia.ng" or "afia.vercel.app/store/adafabrics".
export const storeLinkText = (username: string) => (STORE_SUBDOMAINS ? `${username}.${ROOT_DOMAIN}` : `${ROOT_DOMAIN}/store/${username}`);

// The link a seller shares. Falls back to the path link until they have a store name.
export const storeUrl = (shop: { slug: string; subdomain?: string | null }) =>
  shop.subdomain ? `${STORE_PROTOCOL}://${storeLinkText(shop.subdomain)}` : `${STORE_PROTOCOL}://${ROOT_DOMAIN}/s/${shop.slug}`;
export const mainUrl = (path = "/") => `${STORE_PROTOCOL}://${ROOT_DOMAIN}${path}`;

// Where to go after signing in: a path on this site, or a page on Afia or a store subdomain.
// Anything else is ignored, so a crafted link can't send people to another site.
export const safeNext = (next: string | null) => {
  // Browsers drop tabs and newlines in URLs, which would turn "/\t/evil.com" into "//evil.com".
  if (!next || /[\s\u0000-\u001f\\]/.test(next)) return null;
  if (/^\/(?!\/)/.test(next)) return next;
  try {
    const url = new URL(next);
    if (url.protocol === `${STORE_PROTOCOL}:` && (url.host === ROOT_DOMAIN || url.host.endsWith(`.${ROOT_DOMAIN}`)) && !url.username && !url.password) return url.toString();
  } catch {
    // Not a URL.
  }
  return null;
};


// Okpara Square, central Enugu.
export const ENUGU_CENTER: [number, number] = [7.4988, 6.4413];

export const RADIUS_OPTIONS = [
  { value: "1", label: "1 km" },
  { value: "3", label: "3 km" },
  { value: "5", label: "5 km" },
  { value: "10", label: "10 km" },
  { value: "all", label: "All Enugu" },
] as const;
