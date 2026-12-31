require("dotenv").config({ quiet: true });
const path = require("path");
const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const helmet = require("helmet");
const errorHandler = require("./middleware/errorHandler");
const authRoutes = require("./modules/auth/auth.route");
const { router: shopRoutes, publicRouter: publicShopRoutes } = require("./modules/shops/shop.route");
const publicProductRoutes = require("./modules/products/product.public.route");
const categoryRoutes = require("./modules/categories/category.route");
const discoveryRoutes = require("./modules/discovery/discovery.route");
const { publicRouter: publicDocumentRoutes } = require("./modules/sales/sales.route");
const adminRoutes = require("./modules/admin/admin.route");
const notificationRoutes = require("./modules/notifications/notification.route");
const { router: streamRoutes } = require("./modules/realtime/stream");
const { deviceRouter: deviceRoutes } = require("./modules/devices/device.route");

// Money is stored as BIGINT kobo. Totals are capped well below 2^53, so plain JSON numbers are exact.
BigInt.prototype.toJSON = function toJSON() {
  return Number(this);
};

const { afterReply, keepsAwake } = require("./utils/afterReply");
const push = require("./modules/notifications/push.service");

const app = express();

// How many proxies sit in front of the API, so req.ip (used by rate limits) is the visitor's address.
// 1 = the host's own load balancer. 2 when the web app forwards /api to us (API_PROXY_TARGET on Vercel).
// Too low and every visitor shares the proxy's address (and its rate limits); too high and visitors
// can fake their address.
app.set("trust proxy", Math.max(0, Number(process.env.TRUST_PROXY ?? 1)));
app.disable("x-powered-by");
// API answers are mostly one person's own data (saved shops, carts, orders). No ETags, so browsers
// don't revalidate and reuse a stored copy: one fetched from another site of ours (main site vs a
// store's subdomain) comes back with the wrong CORS origin and the request fails.
app.set("etag", false);
// Standard security headers. Uploaded images are loaded by the web app on another origin.
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
// The web app, plus every storefront at <name>.<STORE_ROOT_DOMAIN>. Storefronts are pages of our own
// app (themes, never seller HTML or scripts), so they're as trusted as the main site.
const APP_ORIGINS = new Set(["http://localhost:3000", process.env.CORS_ORIGIN].filter(Boolean));
const storeRoot = (process.env.STORE_ROOT_DOMAIN || "localhost:3000").toLowerCase();
const storeScheme = storeRoot.startsWith("localhost") ? "http" : "https";
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const STORE_ORIGIN = new RegExp(`^${storeScheme}://[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?\\.${escapeRe(storeRoot)}$`);
app.use(
  cors({
    origin: (origin, done) => done(null, !origin || APP_ORIGINS.has(origin) || STORE_ORIGIN.test(origin)),
    credentials: true,
  })
);
// Phone alerts a request creates are sent as soon as its reply is out.
app.use("/api", afterReply);
// Payment provider callbacks are signed over the exact bytes sent, so they skip the JSON parser.
app.post("/api/payments/webhook", require("./modules/notifications/email.outbox").flushBeforeReply, express.raw({ type: "*/*", limit: "200kb" }), require("./modules/payments/payments.route").webhook);
// Product import sends a whole CSV file; only those two routes take a bigger body.
app.use(/^\/api\/shops\/[^/]+\/products\/import(\/preview)?$/, express.json({ limit: "1200kb" }));
app.use(express.json({ limit: "100kb" }));
// Nothing from the API is stored by browsers or CDNs unless a route says so (public lists that
// are the same for everyone set their own short cache).
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use(cookieParser());
// Important notifications are emailed before the reply that created them goes out.
app.use("/api", require("./modules/notifications/email.outbox").flushBeforeReply);
// API health numbers for the admin dashboard (requests, speed, failures per endpoint per hour).
app.use("/api", require("./modules/telemetry/telemetry.service").apiTimer);
app.use("/uploads", express.static(path.join(__dirname, "../public/uploads"), { maxAge: "30d" }));

// phoneAlerts: push keys are set. staysAwake: the host lets us finish work after replying.
app.get("/api/health", (req, res) => res.json({ ok: true, phoneAlerts: push.enabled(), staysAwake: keepsAwake() }));
app.use("/api/auth", authRoutes);
app.use("/api/shops", shopRoutes);
app.use("/api/public/shops", publicShopRoutes);
app.use("/api/public/products", publicProductRoutes);
app.use("/api/public/products", require("./modules/questions/question.route").publicRouter);
app.use("/api/public/documents", publicDocumentRoutes);
app.use("/api/public/events", require("./modules/stats/stats.route").publicRouter);
app.use("/api/public/telemetry", require("./modules/telemetry/telemetry.route"));
app.use("/api/public/posts", require("./modules/posts/post.route").publicRouter);
app.use("/api/public/payments", require("./modules/payments/payments.route").publicRouter);
app.use("/api/public", require("./modules/trust/trust.route").publicRouter);
app.use("/api/public", require("./modules/promotions/promo.route").publicRouter);
app.use("/api/categories", categoryRoutes);
app.use("/api/discover", discoveryRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/notifications", notificationRoutes);
const growth = require("./modules/growth/growth.route");
app.use("/api/me/referral", growth.referralRouter);
app.use("/api/agent", growth.agentRouter);
app.use("/api/admin/agents", growth.adminRouter);
app.use("/api/me/market", require("./modules/market/market.route").buyerRouter);
app.use("/api/me/questions", require("./modules/questions/question.route").buyerRouter);
app.use("/api/me", require("./modules/trust/trust.route").buyerRouter);
app.use("/api/me", require("./modules/buyers/buyer.route"));
app.use("/api/stream", streamRoutes);
app.use("/api/device", deviceRoutes);

app.use((req, res) => res.status(404).json({ message: "Not found" }));
app.use(errorHandler);

module.exports = app;
