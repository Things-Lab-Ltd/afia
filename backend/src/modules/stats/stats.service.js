const { Prisma } = require("@prisma/client");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { watDate, watDateStart, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");

// Things a buyer's browser reports. SEARCH is counted by the server itself.
const CLIENT_KINDS = ["STORE_VIEW", "PRODUCT_VIEW", "WHATSAPP_TAP", "CALL_TAP", "DIRECTIONS_TAP", "SHARE", "POST_VISIT"];
const POST_CODE = /^[A-Za-z0-9_-]{6,16}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Link previews, crawlers and monitors aren't buyers.
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|lighthouse|curl|wget|python|node-fetch|axios/i;
const isBot = (ua) => !ua || BOT.test(ua);

// "  Black  SHOES!! " → "black shoes". Short or empty → null (not counted).
const normalizeTerm = (q) => {
  const term = String(q ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .trim();
  return term.length >= 2 ? term : null;
};

// Adds to today's counters in one statement. rows: [{ shopId, kind, key, n }].
const bump = async (rows, db = prisma) => {
  if (!rows.length) return;
  const day = watDate();
  const values = rows.map((r) => Prisma.sql`(${r.shopId}, ${day}::date, ${r.kind}::"StatKind", ${r.key ?? ""}, ${r.n ?? 1})`);
  await db.$executeRaw`
    INSERT INTO "ShopStat" ("shopId", "day", "kind", "key", "count") VALUES ${Prisma.join(values)}
    ON CONFLICT ("shopId", "day", "kind", "key") DO UPDATE SET "count" = "ShopStat"."count" + EXCLUDED."count"`;
};

// A batch of events from a page. Unknown shops or products are dropped, not errors, so a stale
// page never shows the buyer a problem.
const recordEvents = async (events, { ip, ua }) => {
  if (isBot(ua)) return 0;
  await limit(`events:ip:${ip}`, 600, 3_600_000, "Too many events");
  const clean = new Map();
  for (const e of events) {
    if (!e || !CLIENT_KINDS.includes(e.kind) || !UUID.test(String(e.shopId))) continue;
    if (e.kind === "POST_VISIT") {
      // A visit from a Daily Post link: key = the post's code (checked against the shop below).
      if (!POST_CODE.test(String(e.code ?? ""))) continue;
      clean.set(`${e.shopId}|POST_VISIT|${e.code}`, { shopId: e.shopId, kind: e.kind, key: String(e.code), post: true });
      continue;
    }
    const productId = e.kind === "PRODUCT_VIEW" ? String(e.productId ?? "") : "";
    if (e.kind === "PRODUCT_VIEW" && !UUID.test(productId)) continue;
    // The same thing twice in one batch counts once.
    clean.set(`${e.shopId}|${e.kind}|${productId}`, { shopId: e.shopId, kind: e.kind, key: productId });
  }
  const rows = [...clean.values()];
  if (!rows.length) return 0;
  const shopIds = [...new Set(rows.map((r) => r.shopId))];
  const productIds = [...new Set(rows.filter((r) => r.key && !r.post).map((r) => r.key))];
  const codes = [...new Set(rows.filter((r) => r.post).map((r) => r.key))];
  const [shops, products, posts] = await Promise.all([
    prisma.shop.findMany({ where: { id: { in: shopIds }, status: { not: "SUSPENDED" } }, select: { id: true } }),
    productIds.length ? prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, shopId: true } }) : [],
    codes.length ? prisma.dailyPost.findMany({ where: { code: { in: codes } }, select: { code: true, shopId: true } }) : [],
  ]);
  const liveShops = new Set(shops.map((s) => s.id));
  const productShop = new Map(products.map((p) => [p.id, p.shopId]));
  const postShop = new Map(posts.map((p) => [p.code, p.shopId]));
  const valid = rows
    .filter((r) => liveShops.has(r.shopId) && (!r.key || (r.post ? postShop.get(r.key) : productShop.get(r.key)) === r.shopId))
    .map(({ post, ...r }) => r);
  await bump(valid);
  return valid.length;
};

// Counted where the search runs, never from the browser. Failures never affect the search.
const recordShopSearch = (shopId, q, ua) => {
  const term = normalizeTerm(q);
  if (!term || isBot(ua)) return;
  bump([{ shopId, kind: "SEARCH", key: term }]).catch((err) => console.error("search stat:", err.message));
};

const recordMapSearch = (q, found, ua) => {
  const term = normalizeTerm(q);
  if (!term || isBot(ua)) return;
  const zero = found ? 0 : 1;
  prisma.$executeRaw`
    INSERT INTO "SearchStat" ("day", "term", "count", "zeroCount") VALUES (${watDate()}::date, ${term}, 1, ${zero})
    ON CONFLICT ("day", "term") DO UPDATE SET "count" = "SearchStat"."count" + 1, "zeroCount" = "SearchStat"."zeroCount" + ${zero}`.catch((err) =>
    console.error("map search stat:", err.message)
  );
};

const ymd = (d) => d.toISOString().slice(0, 10);

// Seller insights for the last `days` days (today included) and the same length before, to compare.
const shopInsights = async (shopId, userId, days) => {
  await getShopAccess(shopId, userId, "reports.view");
  const today = watDateStart(watDate());
  const from = new Date(today.getTime() - (days - 1) * DAY_MS);
  const prevFrom = new Date(from.getTime() - days * DAY_MS);
  const fromDay = new Date(`${watDate(from)}T00:00:00Z`);
  const prevDay = new Date(`${watDate(prevFrom)}T00:00:00Z`);

  const [totals, prev, daily, topProducts, topSearches] = await Promise.all([
    prisma.shopStat.groupBy({ by: ["kind"], where: { shopId, day: { gte: fromDay } }, _sum: { count: true } }),
    prisma.shopStat.groupBy({ by: ["kind"], where: { shopId, day: { gte: prevDay, lt: fromDay } }, _sum: { count: true } }),
    prisma.shopStat.groupBy({
      by: ["day"],
      where: { shopId, day: { gte: fromDay }, kind: { in: ["STORE_VIEW", "PRODUCT_VIEW"] } },
      _sum: { count: true },
      orderBy: { day: "asc" },
    }),
    prisma.shopStat.groupBy({
      by: ["key"],
      where: { shopId, day: { gte: fromDay }, kind: "PRODUCT_VIEW" },
      _sum: { count: true },
      orderBy: { _sum: { count: "desc" } },
      take: 10,
    }),
    prisma.shopStat.groupBy({
      by: ["key"],
      where: { shopId, day: { gte: fromDay }, kind: "SEARCH" },
      _sum: { count: true },
      orderBy: { _sum: { count: "desc" } },
      take: 10,
    }),
  ]);
  const sum = (rows) => Object.fromEntries(rows.map((r) => [r.kind, r._sum.count ?? 0]));
  const names = await prisma.product.findMany({
    where: { shopId, id: { in: topProducts.map((p) => p.key) } },
    select: { id: true, name: true, images: { orderBy: { position: "asc" }, take: 1, select: { url: true } } },
  });
  const byId = new Map(names.map((p) => [p.id, p]));
  // Every day in the range, zero where nothing happened, so charts don't skip days.
  const views = new Map(daily.map((d) => [ymd(d.day), d._sum.count ?? 0]));
  const series = Array.from({ length: days }, (_, i) => {
    const day = ymd(new Date(fromDay.getTime() + i * DAY_MS));
    return { day, views: views.get(day) ?? 0 };
  });
  return {
    days,
    totals: sum(totals),
    previous: sum(prev),
    series,
    topProducts: topProducts
      .filter((p) => byId.has(p.key))
      .map((p) => ({ id: p.key, name: byId.get(p.key).name, image: byId.get(p.key).images[0]?.url ?? null, views: p._sum.count ?? 0 })),
    topSearches: topSearches.map((s) => ({ term: s.key, count: s._sum.count ?? 0 })),
  };
};

// Admin: what people look for on the map, and what they don't find.
const mapSearchInsights = async (days) => {
  const from = new Date(`${watDate(new Date(Date.now() - (days - 1) * DAY_MS))}T00:00:00Z`);
  const [top, missing] = await Promise.all([
    prisma.searchStat.groupBy({ by: ["term"], where: { day: { gte: from } }, _sum: { count: true, zeroCount: true }, orderBy: { _sum: { count: "desc" } }, take: 30 }),
    prisma.searchStat.groupBy({
      by: ["term"],
      where: { day: { gte: from }, zeroCount: { gt: 0 } },
      _sum: { zeroCount: true },
      orderBy: { _sum: { zeroCount: "desc" } },
      take: 30,
    }),
  ]);
  return {
    days,
    top: top.map((t) => ({ term: t.term, count: t._sum.count ?? 0, notFound: t._sum.zeroCount ?? 0 })),
    notFound: missing.map((t) => ({ term: t.term, count: t._sum.zeroCount ?? 0 })),
  };
};

module.exports = { CLIENT_KINDS, isBot, normalizeTerm, bump, recordEvents, recordShopSearch, recordMapSearch, shopInsights, mapSearchInsights };
