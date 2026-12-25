// Tracking for the Afia team's analytics. Nothing here may slow down or break a request: events are
// buffered in memory and written in batches, and every write failure is swallowed (logged once).
const jwt = require("jsonwebtoken");
const prisma = require("../../config/prismaClient");
const { watDate } = require("../../utils/time");

const TEST = process.env.NODE_ENV === "test";
const FLUSH_MS = 5_000;
const KEEP_DAYS = 180;
const MAX_BUFFER = 5_000;

let buffer = [];
let warned = false;
const warn = (err) => {
  if (!warned) console.error("[telemetry] write failed:", err.message);
  warned = true;
};

const clip = (v, max) => (v == null ? null : String(v).slice(0, max));
// Props are small facts (method, status, label), never personal details. Capped in size.
const cleanProps = (props) => {
  if (!props || typeof props !== "object") return undefined;
  const json = JSON.stringify(props);
  return json.length > 2000 ? { truncated: json.slice(0, 2000) } : props;
};

// Server side: track("auth.login", { userId, props: { method: "google" } }).
const track = (name, { userId, shopId, visitorId, sessionId, path, props, platform, device } = {}) => {
  if (TEST) return;
  if (buffer.length >= MAX_BUFFER) return;
  buffer.push({
    name: clip(name, 60),
    userId: userId ?? null,
    shopId: shopId ?? null,
    visitorId: clip(visitorId, 64),
    sessionId: clip(sessionId, 64),
    path: clip(path, 300),
    props: cleanProps(props),
    platform: clip(platform, 10),
    device: clip(device, 10),
  });
};

const flush = async () => {
  if (!buffer.length) return;
  const rows = buffer;
  buffer = [];
  await prisma.appEvent.createMany({ data: rows }).catch(warn);
};

// --- API health (per hour, per route, per status class) ----------------------------------------

const apiStats = new Map();
const recordRequest = (route, status, ms) => {
  if (TEST) return;
  const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
  const key = `${hour}|${route}|${Math.floor(status / 100)}`;
  const s = apiStats.get(key) ?? { count: 0, totalMs: 0, maxMs: 0 };
  s.count += 1;
  s.totalMs += ms;
  s.maxMs = Math.max(s.maxMs, ms);
  apiStats.set(key, s);
};
const flushApiStats = async () => {
  if (!apiStats.size) return;
  const entries = [...apiStats.entries()];
  apiStats.clear();
  for (const [key, s] of entries) {
    const [hour, route, status] = key.split("|");
    await prisma.$executeRaw`
      INSERT INTO "ApiStat" (hour, route, status, count, "totalMs", "maxMs")
      VALUES (${new Date(hour)}, ${route}, ${Number(status)}, ${s.count}, ${Math.round(s.totalMs)}, ${Math.round(s.maxMs)})
      ON CONFLICT (hour, route, status) DO UPDATE SET
        count = "ApiStat".count + EXCLUDED.count,
        "totalMs" = "ApiStat"."totalMs" + EXCLUDED."totalMs",
        "maxMs" = GREATEST("ApiStat"."maxMs", EXCLUDED."maxMs")`.catch(warn);
  }
};

// Express middleware: times every API request. The route is the matched pattern
// ("GET /api/shops/:shopId/invoices"), so ids don't split one endpoint into thousands.
const apiTimer = (req, res, next) => {
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    // Turned away before a route matched (signed out, rate limited, unknown address): group by the
    // first part of the address, e.g. "/api/admin/*".
    const pattern = req.route?.path
      ? `${req.baseUrl}${typeof req.route.path === "string" ? req.route.path : ""}`
      : `${req.originalUrl.split("?")[0].split("/").slice(0, 3).join("/")}/*`;
    recordRequest(`${req.method} ${pattern}`.slice(0, 200), res.statusCode, ms);
  });
  next();
};

// --- From the app (browsers) -------------------------------------------------------------------

// Who's signed in, if anyone: the access token is optional here and never required.
const userFrom = (req) => {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  try {
    const p = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    return p.type === "access" ? p.sub : null;
  } catch {
    return null;
  }
};

const deviceFrom = (ua = "") => (/ipad|tablet/i.test(ua) ? "tablet" : /mobi|android|iphone/i.test(ua) ? "mobile" : "desktop");

// A batch from one browser: events plus seconds of use since the last batch.
const recordClient = async (req, body) => {
  if (TEST) return;
  const userId = userFrom(req);
  const ua = req.get("user-agent") || "";
  const device = deviceFrom(ua);
  const platform = body.platform === "app" ? "app" : "web";
  const base = { userId, visitorId: body.visitorId, sessionId: body.sessionId, platform, device };
  let pageViews = 0;
  for (const e of body.events ?? []) {
    if (e.name === "page_view") pageViews += 1;
    track(e.name, { ...base, shopId: e.shopId, path: e.path, props: e.props });
  }
  const seconds = Math.min(Math.max(Math.round(body.seconds ?? 0), 0), 300);
  if (!seconds && !pageViews && !body.newSession) return;
  const day = new Date(`${watDate()}T00:00:00Z`);
  await prisma.$executeRaw`
    INSERT INTO "UsageDay" (day, "visitorId", "userId", seconds, "pageViews", sessions, platform, device, "firstAt", "lastAt")
    VALUES (${day}, ${body.visitorId}, ${userId}, ${seconds}, ${pageViews}, ${body.newSession ? 1 : 0}, ${platform}, ${device}, now(), now())
    ON CONFLICT (day, "visitorId") DO UPDATE SET
      seconds = "UsageDay".seconds + EXCLUDED.seconds,
      "pageViews" = "UsageDay"."pageViews" + EXCLUDED."pageViews",
      sessions = "UsageDay".sessions + EXCLUDED.sessions,
      "userId" = coalesce(EXCLUDED."userId", "UsageDay"."userId"),
      platform = EXCLUDED.platform,
      device = EXCLUDED.device,
      "lastAt" = now()`.catch(warn);
};

// --- Background: write buffers, forget old events ----------------------------------------------

let timers = [];
const start = () => {
  if (TEST || timers.length) return;
  timers.push(setInterval(flush, FLUSH_MS).unref());
  timers.push(setInterval(flushApiStats, 60_000).unref());
  const prune = () =>
    prisma.appEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } } }).catch(warn);
  timers.push(setInterval(prune, 6 * 3_600_000).unref());
};
const stop = async () => {
  timers.forEach(clearInterval);
  timers = [];
  await flush();
  await flushApiStats();
};

module.exports = { track, apiTimer, recordClient, recordRequest, start, stop, flush, deviceFrom };
