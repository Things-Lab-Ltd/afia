// The web app's address (the main site, not a store link), for links sent to buyers and providers.
const root = () => process.env.STORE_ROOT_DOMAIN || "localhost:3000";
const scheme = () => (root().startsWith("localhost") ? "http" : "https");

const appUrl = (path = "/") => `${scheme()}://${root()}${path}`;

// A shop's own store link (its subdomain when it has one).
const storeLink = (shop) => (shop.subdomain ? `${scheme()}://${shop.subdomain}.${root()}/` : appUrl(`/s/${shop.slug}`));

module.exports = { appUrl, storeLink };
