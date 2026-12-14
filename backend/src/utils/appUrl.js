// The web app's address (the main site, not a store link), for links sent to buyers and providers.
const root = () => process.env.STORE_ROOT_DOMAIN || "localhost:3000";
const scheme = () => (root().startsWith("localhost") ? "http" : "https");

const appUrl = (path = "/") => `${scheme()}://${root()}${path}`;

// Store links as <username>.<root> (needs our own domain with wildcard DNS), or with
// STORE_SUBDOMAINS=false (e.g. on a free hosting address) <root>/store/<username>.
const subdomains = () => process.env.STORE_SUBDOMAINS !== "false";

// A shop's own store link (its username when it has one).
const storeLink = (shop) =>
  !shop.subdomain ? appUrl(`/s/${shop.slug}`) : subdomains() ? `${scheme()}://${shop.subdomain}.${root()}/` : appUrl(`/store/${shop.subdomain}`);

module.exports = { appUrl, storeLink };
