const prisma = require("../../config/prismaClient");
const { watDate, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");
const { isBot, normalizeTerm } = require("./stats.service");

// Search demand by area (item 44). Map searches made with the buyer's location are counted per
// square of about 2 km (0.02°). Sellers see what people search for around their shop, never who
// searched or exactly where, and only terms searched a few times (one person's search stays private).

const CELL_DEG = 0.02;
const MIN_COUNT = 3;
const cellIndex = (deg) => Math.floor(deg / CELL_DEG);
const cellOf = (lat, lng) => `${cellIndex(lat)}:${cellIndex(lng)}`;
// The shop's square and the eight around it (about 6 km across).
const cellsAround = (lat, lng) => {
  const [a, b] = [cellIndex(lat), cellIndex(lng)];
  const out = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(`${a + i}:${b + j}`);
  return out;
};

const recordAreaSearch = (q, lat, lng, found, ua) => {
  const term = normalizeTerm(q);
  if (!term || isBot(ua) || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const zero = found ? 0 : 1;
  prisma.$executeRaw`
    INSERT INTO "SearchAreaStat" ("day", "cell", "term", "count", "zeroCount") VALUES (${watDate()}::date, ${cellOf(lat, lng)}, ${term}, 1, ${zero})
    ON CONFLICT ("day", "cell", "term") DO UPDATE SET "count" = "SearchAreaStat"."count" + 1, "zeroCount" = "SearchAreaStat"."zeroCount" + ${zero}`.catch((err) =>
    console.error("area search stat:", err.message)
  );
};

// For a physical shop: top searches nearby in the last 30 days, and whether the shop sells it.
const nearbyDemand = async (shopId, userId) => {
  const { shop } = await getShopAccess(shopId, userId, "reports.view");
  if (shop.latitude == null || shop.longitude == null) return { available: false, terms: [] };
  const from = new Date(`${watDate(new Date(Date.now() - 29 * DAY_MS))}T00:00:00Z`);
  const rows = await prisma.searchAreaStat.groupBy({
    by: ["term"],
    where: { cell: { in: cellsAround(shop.latitude, shop.longitude) }, day: { gte: from } },
    _sum: { count: true, zeroCount: true },
    having: { count: { _sum: { gte: MIN_COUNT } } },
    orderBy: { _sum: { count: "desc" } },
    take: 25,
  });
  // Does this shop have something matching each term? (Same matching idea as search, kept simple.)
  const terms = await Promise.all(
    rows.map(async (r) => {
      const words = r.term.split(" ").filter((w) => w.length >= 3);
      const matches = words.length
        ? await prisma.product.count({ where: { shopId, isActive: true, AND: words.map((w) => ({ name: { contains: w, mode: "insensitive" } })) } })
        : 0;
      return { term: r.term, searches: r._sum.count ?? 0, notFound: r._sum.zeroCount ?? 0, youSell: matches > 0 };
    })
  );
  return { available: true, days: 30, terms };
};

module.exports = { recordAreaSearch, nearbyDemand, cellOf, cellsAround, CELL_DEG, MIN_COUNT };
