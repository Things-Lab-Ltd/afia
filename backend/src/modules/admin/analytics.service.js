// Numbers for the Afia team's admin dashboard (the separate afia-admin app reads these through
// /api/admin/analytics). Everything is counted in Enugu days (WAT, UTC+1). Money is in kobo.
// Read-only: nothing here changes data.
const { Prisma } = require("@prisma/client");
const prisma = require("../../config/prismaClient");
const { DAY_MS, periodStarts, watDate } = require("../../utils/time");
const { CELL_DEG } = require("../stats/demand.service");

const n = (v) => Number(v ?? 0);
// Enugu calendar day of a timestamp column, as text.
const day = (col) => Prisma.raw(`to_char((${col} + interval '1 hour')::date, 'YYYY-MM-DD')`);

// The period asked for, and the one just before it (for "vs previous period").
const window = (days) => {
  const to = new Date();
  const from = new Date(periodStarts(to).today.getTime() - (days - 1) * DAY_MS);
  const prevFrom = new Date(from.getTime() - days * DAY_MS);
  // Daily-counter tables (ShopStat, SearchStat, UserActiveDay) store Enugu dates.
  return { from, to, prevFrom, days, fromDay: watDate(from), toDay: watDate(to), prevFromDay: watDate(prevFrom) };
};

// Every day in the window, oldest first, so charts have no gaps.
const dayList = ({ from, days }) => Array.from({ length: days }, (_, i) => new Date(from.getTime() + i * DAY_MS + 3_600_000).toISOString().slice(0, 10));
const fill = (days, rows, field = "v") => {
  const m = new Map(rows.map((r) => [r.d, n(r[field])]));
  return days.map((d) => m.get(d) ?? 0);
};

// --- Headline numbers, this period vs the one before -------------------------------------------

const periodNumbers = async (from, to, fromDay, toDay) => {
  const [users, shops, sales, orders, online, stats, products, reviews, disputes, kyc, active, activeShops] = await Promise.all([
    prisma.user.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.shop.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.invoice.aggregate({ where: { status: "PAID", paidAt: { gte: from, lt: to } }, _sum: { totalKobo: true }, _count: true }),
    prisma.invoice.count({ where: { source: "STOREFRONT", createdAt: { gte: from, lt: to } } }),
    prisma.$queryRaw`SELECT count(*)::int AS c, coalesce(sum("amountKobo"),0)::bigint AS amt,
        coalesce(sum("amountKobo" - coalesce("sellerShareKobo","amountKobo")),0)::bigint AS kept
      FROM "PaymentAttempt" WHERE status = 'SUCCESS' AND "paidAt" >= ${from} AND "paidAt" < ${to}`,
    prisma.$queryRaw`SELECT kind::text AS k, sum(count)::int AS c FROM "ShopStat"
      WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1`,
    prisma.product.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.review.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.dispute.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.shopKyc.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.$queryRaw`SELECT count(DISTINCT "userId")::int AS c FROM "UserActiveDay" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1`,
    prisma.$queryRaw`SELECT count(DISTINCT "shopId")::int AS c FROM "Invoice" WHERE "createdAt" >= ${from} AND "createdAt" < ${to}`,
  ]);
  const stat = Object.fromEntries(stats.map((r) => [r.k, r.c]));
  const gmv = n(sales._sum.totalKobo);
  return {
    newUsers: users,
    activeUsers: active[0].c,
    newShops: shops,
    activeShops: activeShops[0].c,
    gmvKobo: gmv,
    sales: sales._count,
    avgSaleKobo: sales._count ? Math.round(gmv / sales._count) : 0,
    storefrontOrders: orders,
    onlinePayments: online[0].c,
    onlineKobo: n(online[0].amt),
    afiaKeptKobo: n(online[0].kept),
    storeViews: stat.STORE_VIEW ?? 0,
    productViews: stat.PRODUCT_VIEW ?? 0,
    contactTaps: (stat.WHATSAPP_TAP ?? 0) + (stat.CALL_TAP ?? 0) + (stat.DIRECTIONS_TAP ?? 0),
    shares: stat.SHARE ?? 0,
    productsAdded: products,
    reviews,
    disputes,
    idChecks: kyc,
  };
};

const overview = async (days) => {
  const w = window(days);
  const [now, before, totals] = await Promise.all([periodNumbers(w.from, w.to, w.fromDay, w.toDay), periodNumbers(w.prevFrom, w.from, w.prevFromDay, watDate(new Date(w.from.getTime() - 1))), allTime()]);
  return { days, from: w.from, now, before, totals };
};

const allTime = async () => {
  const [users, shops, products, customers, staff, paid, online, admins] = await Promise.all([
    prisma.user.count(),
    prisma.shop.count(),
    prisma.product.count({ where: { isActive: true } }),
    prisma.customer.count(),
    prisma.shopMember.count({ where: { status: "ACTIVE" } }),
    prisma.invoice.aggregate({ where: { status: "PAID" }, _sum: { totalKobo: true }, _count: true }),
    prisma.paymentAttempt.aggregate({ where: { status: "SUCCESS" }, _sum: { amountKobo: true }, _count: true }),
    prisma.user.count({ where: { role: "ADMIN" } }),
  ]);
  return {
    users,
    shops,
    products,
    customers,
    staff,
    admins,
    gmvKobo: n(paid._sum.totalKobo),
    sales: paid._count,
    onlineKobo: n(online._sum.amountKobo),
    onlinePayments: online._count,
  };
};

// --- Day-by-day series for charts ---------------------------------------------------------------

const series = async (days) => {
  const w = window(days);
  const { from, to, fromDay, toDay } = w;
  const q = (sql) => prisma.$queryRaw(sql);
  const [signups, shops, sales, orders, online, stats, products, active, activeShops, searches, kyc] = await Promise.all([
    q(Prisma.sql`SELECT ${day('"createdAt"')} AS d, count(*)::int AS v FROM "User" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`),
    q(Prisma.sql`SELECT ${day('"createdAt"')} AS d, count(*)::int AS v FROM "Shop" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`),
    q(Prisma.sql`SELECT ${day('"paidAt"')} AS d, count(*)::int AS v, sum("totalKobo")::bigint AS kobo FROM "Invoice"
      WHERE status = 'PAID' AND "paidAt" >= ${from} AND "paidAt" < ${to} GROUP BY 1`),
    q(Prisma.sql`SELECT ${day('"createdAt"')} AS d, count(*)::int AS v FROM "Invoice" WHERE source = 'STOREFRONT' AND "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`),
    q(Prisma.sql`SELECT ${day('"paidAt"')} AS d, count(*)::int AS v, sum("amountKobo")::bigint AS kobo FROM "PaymentAttempt"
      WHERE status = 'SUCCESS' AND "paidAt" >= ${from} AND "paidAt" < ${to} GROUP BY 1`),
    q(Prisma.sql`SELECT to_char(day, 'YYYY-MM-DD') AS d, kind::text AS k, sum(count)::int AS v FROM "ShopStat"
      WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1, 2`),
    q(Prisma.sql`SELECT ${day('"createdAt"')} AS d, count(*)::int AS v FROM "Product" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`),
    q(Prisma.sql`SELECT to_char(day, 'YYYY-MM-DD') AS d, count(*)::int AS v FROM "UserActiveDay" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1`),
    q(Prisma.sql`SELECT ${day('"createdAt"')} AS d, count(DISTINCT "shopId")::int AS v FROM "Invoice" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`),
    q(Prisma.sql`SELECT to_char(day, 'YYYY-MM-DD') AS d, sum(count)::int AS v, sum("zeroCount")::int AS zero FROM "SearchStat"
      WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1`),
    q(Prisma.sql`SELECT ${day('"createdAt"')} AS d, count(*)::int AS v FROM "ShopKyc" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`),
  ]);
  const ds = dayList(w);
  const kind = (k) => fill(ds, stats.filter((r) => r.k === k));
  return {
    days: ds,
    series: {
      signups: fill(ds, signups),
      shops: fill(ds, shops),
      activeUsers: fill(ds, active),
      activeShops: fill(ds, activeShops),
      sales: fill(ds, sales),
      gmvKobo: fill(ds, sales, "kobo"),
      storefrontOrders: fill(ds, orders),
      onlinePayments: fill(ds, online),
      onlineKobo: fill(ds, online, "kobo"),
      storeViews: kind("STORE_VIEW"),
      productViews: kind("PRODUCT_VIEW"),
      whatsappTaps: kind("WHATSAPP_TAP"),
      callTaps: kind("CALL_TAP"),
      directionsTaps: kind("DIRECTIONS_TAP"),
      shares: kind("SHARE"),
      postVisits: kind("POST_VISIT"),
      searches: fill(ds, searches),
      zeroResultSearches: fill(ds, searches, "zero"),
      productsAdded: fill(ds, products),
      idChecks: fill(ds, kyc),
    },
  };
};

// --- How far new sellers get --------------------------------------------------------------------

const funnel = async () => {
  const [r] = await prisma.$queryRaw`
    WITH s AS (
      SELECT sh.id,
        EXISTS (SELECT 1 FROM "Product" p WHERE p."shopId" = sh.id) AS has_product,
        EXISTS (SELECT 1 FROM "Product" p JOIN "ProductImage" i ON i."productId" = p.id WHERE p."shopId" = sh.id) AS has_photo,
        (SELECT count(*) FROM "Invoice" v WHERE v."shopId" = sh.id AND v.status = 'PAID') AS paid_sales,
        sh."kycStatus" = 'VERIFIED' AS verified,
        EXISTS (SELECT 1 FROM "ShopPayout" o WHERE o."shopId" = sh.id) AS has_bank,
        sh."cardPayments" AS card_on,
        EXISTS (SELECT 1 FROM "PaymentAttempt" a WHERE a."shopId" = sh.id AND a.status = 'SUCCESS') AS paid_online,
        sh."acceptsOrders" AS takes_orders,
        EXISTS (SELECT 1 FROM "Invoice" v WHERE v."shopId" = sh.id AND v.source = 'STOREFRONT') AS got_order
      FROM "Shop" sh
    )
    SELECT
      (SELECT count(*) FROM "User")::int AS users,
      (SELECT count(DISTINCT "ownerId") FROM "Shop")::int AS owners,
      count(*)::int AS shops,
      count(*) FILTER (WHERE has_product)::int AS with_product,
      count(*) FILTER (WHERE has_photo)::int AS with_photo,
      count(*) FILTER (WHERE paid_sales >= 1)::int AS first_sale,
      count(*) FILTER (WHERE paid_sales >= 10)::int AS ten_sales,
      count(*) FILTER (WHERE paid_sales >= 100)::int AS hundred_sales,
      count(*) FILTER (WHERE takes_orders)::int AS takes_orders,
      count(*) FILTER (WHERE got_order)::int AS got_order,
      count(*) FILTER (WHERE verified)::int AS verified,
      count(*) FILTER (WHERE has_bank)::int AS has_bank,
      count(*) FILTER (WHERE card_on)::int AS card_on,
      count(*) FILTER (WHERE paid_online)::int AS paid_online
    FROM s`;
  return {
    people: { users: r.users, owners: r.owners },
    steps: [
      { key: "shops", label: "Shops opened", value: r.shops },
      { key: "with_product", label: "Added a product", value: r.with_product },
      { key: "with_photo", label: "Added a photo", value: r.with_photo },
      { key: "first_sale", label: "First sale", value: r.first_sale },
      { key: "ten_sales", label: "10+ sales", value: r.ten_sales },
      { key: "hundred_sales", label: "100+ sales", value: r.hundred_sales },
    ],
    online: [
      { key: "shops", label: "Shops", value: r.shops },
      { key: "takes_orders", label: "Takes online orders", value: r.takes_orders },
      { key: "got_order", label: "Got an online order", value: r.got_order },
      { key: "verified", label: "ID verified", value: r.verified },
      { key: "has_bank", label: "Bank account saved", value: r.has_bank },
      { key: "card_on", label: "Online payments on", value: r.card_on },
      { key: "paid_online", label: "Got paid online", value: r.paid_online },
    ],
  };
};

// --- Splits: who, what, where, how --------------------------------------------------------------

const breakdowns = async (days) => {
  const { from, to, fromDay, toDay } = window(days);
  const [methods, sources, signupWays, shopTypes, shopStatus, kyc, categories, areas, topShops, topProducts, hours, baskets, fulfillment, orderStatus, roles] =
    await Promise.all([
      prisma.$queryRaw`SELECT coalesce("paymentMethod"::text, 'UNKNOWN') AS k, count(*)::int AS c, sum("totalKobo")::bigint AS kobo FROM "Invoice"
        WHERE status = 'PAID' AND "paidAt" >= ${from} AND "paidAt" < ${to} GROUP BY 1 ORDER BY 3 DESC`,
      prisma.$queryRaw`SELECT source::text AS k, count(*)::int AS c, coalesce(sum("totalKobo") FILTER (WHERE status = 'PAID'), 0)::bigint AS kobo FROM "Invoice"
        WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
      prisma.$queryRaw`SELECT
          count(*) FILTER (WHERE "googleId" IS NOT NULL)::int AS google,
          count(*) FILTER (WHERE "passwordHash" IS NOT NULL)::int AS password,
          count(*) FILTER (WHERE email IS NOT NULL)::int AS email,
          count(*) FILTER (WHERE phone IS NOT NULL)::int AS phone,
          count(*) FILTER (WHERE email IS NULL AND "googleId" IS NULL)::int AS phone_only,
          count(*) FILTER (WHERE "emailVerifiedAt" IS NOT NULL)::int AS email_verified
        FROM "User"`,
      prisma.shop.groupBy({ by: ["type"], _count: true }),
      prisma.shop.groupBy({ by: ["status"], _count: true }),
      prisma.shop.groupBy({ by: ["kycStatus"], _count: true }),
      prisma.$queryRaw`SELECT coalesce(c.name, 'No category') AS k, count(DISTINCT s.id)::int AS shops,
          coalesce(sum(v."totalKobo") FILTER (WHERE v.status = 'PAID' AND v."paidAt" >= ${from} AND v."paidAt" < ${to}), 0)::bigint AS kobo
        FROM "Shop" s LEFT JOIN "Category" c ON c.id = s."categoryId" LEFT JOIN "Invoice" v ON v."shopId" = s.id
        GROUP BY 1 ORDER BY 2 DESC LIMIT 30`,
      prisma.$queryRaw`SELECT coalesce(nullif(s.state, ''), 'Unknown') AS state, coalesce(nullif(s.area, ''), 'Unknown') AS area,
          count(DISTINCT s.id)::int AS shops,
          coalesce(sum(v."totalKobo") FILTER (WHERE v.status = 'PAID' AND v."paidAt" >= ${from} AND v."paidAt" < ${to}), 0)::bigint AS kobo
        FROM "Shop" s LEFT JOIN "Invoice" v ON v."shopId" = s.id GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 50`,
      prisma.$queryRaw`SELECT s.id, s.name, s.slug, s.area, count(v.id)::int AS sales, sum(v."totalKobo")::bigint AS kobo
        FROM "Invoice" v JOIN "Shop" s ON s.id = v."shopId" WHERE v.status = 'PAID' AND v."paidAt" >= ${from} AND v."paidAt" < ${to}
        GROUP BY 1, 2, 3, 4 ORDER BY 6 DESC LIMIT 20`,
      prisma.$queryRaw`SELECT coalesce(p.name, i.description, 'Custom item') AS name, s.name AS shop, sum(i.quantity)::int AS qty, sum(i."lineTotalKobo")::bigint AS kobo
        FROM "InvoiceItem" i JOIN "Invoice" v ON v.id = i."invoiceId" JOIN "Shop" s ON s.id = v."shopId" LEFT JOIN "Product" p ON p.id = i."productId"
        WHERE v.status = 'PAID' AND v."paidAt" >= ${from} AND v."paidAt" < ${to} GROUP BY 1, 2 ORDER BY 4 DESC LIMIT 20`,
      // When people buy: weekday (0 = Sunday) x hour, Enugu time.
      prisma.$queryRaw`SELECT extract(dow FROM "paidAt" + interval '1 hour')::int AS dow, extract(hour FROM "paidAt" + interval '1 hour')::int AS hour, count(*)::int AS c
        FROM "Invoice" WHERE status = 'PAID' AND "paidAt" >= ${from} AND "paidAt" < ${to} GROUP BY 1, 2`,
      prisma.$queryRaw`SELECT CASE WHEN "totalKobo" < 100000 THEN 'Under ₦1k' WHEN "totalKobo" < 500000 THEN '₦1k–5k' WHEN "totalKobo" < 2000000 THEN '₦5k–20k'
          WHEN "totalKobo" < 10000000 THEN '₦20k–100k' ELSE '₦100k+' END AS k, count(*)::int AS c, min("totalKobo") AS lo
        FROM "Invoice" WHERE status = 'PAID' AND "paidAt" >= ${from} AND "paidAt" < ${to} GROUP BY 1 ORDER BY 3`,
      prisma.$queryRaw`SELECT coalesce(fulfillment::text, 'NONE') AS k, count(*)::int AS c FROM "Invoice"
        WHERE source = 'STOREFRONT' AND "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
      prisma.$queryRaw`SELECT CASE WHEN status = 'CANCELLED' THEN 'CANCELLED' ELSE coalesce("orderStatus"::text, 'NEW') END AS k, count(*)::int AS c FROM "Invoice"
        WHERE source = 'STOREFRONT' AND "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
      prisma.shopMember.groupBy({ by: ["role", "status"], _count: true }),
    ]);
  const kv = (rows, key) => rows.map((r) => ({ k: r[key], c: r._count }));
  return {
    paymentMethods: methods.map((r) => ({ k: r.k, c: r.c, kobo: n(r.kobo) })),
    sources: sources.map((r) => ({ k: r.k, c: r.c, kobo: n(r.kobo) })),
    signupWays: signupWays[0],
    shopTypes: kv(shopTypes, "type"),
    shopStatus: kv(shopStatus, "status"),
    kyc: kv(kyc, "kycStatus"),
    categories: categories.map((r) => ({ k: r.k, shops: r.shops, kobo: n(r.kobo) })),
    areas: areas.map((r) => ({ state: r.state, area: r.area, shops: r.shops, kobo: n(r.kobo) })),
    topShops: topShops.map((r) => ({ ...r, kobo: n(r.kobo) })),
    topProducts: topProducts.map((r) => ({ ...r, kobo: n(r.kobo) })),
    hours: hours.map((r) => ({ dow: r.dow, hour: r.hour, c: r.c })),
    baskets: baskets.map((r) => ({ k: r.k, c: r.c })),
    fulfillment: fulfillment.map((r) => ({ k: r.k, c: r.c })),
    orderStatus: orderStatus.map((r) => ({ k: r.k, c: r.c })),
    staff: roles.map((r) => ({ role: r.role, status: r.status, c: r._count })),
  };
};

// --- Do new shops keep selling? Weekly cohorts --------------------------------------------------

const cohorts = async (weeks) => {
  const rows = await prisma.$queryRaw`
    WITH shops AS (
      SELECT id, date_trunc('week', "createdAt" + interval '1 hour') AS wk FROM "Shop"
      WHERE "createdAt" >= date_trunc('week', now() + interval '1 hour') - make_interval(weeks => ${weeks - 1}) - interval '1 hour'
    ),
    act AS (
      SELECT DISTINCT "shopId", date_trunc('week', "createdAt" + interval '1 hour') AS wk FROM "Invoice"
    )
    SELECT to_char(s.wk, 'YYYY-MM-DD') AS cohort, count(DISTINCT s.id)::int AS size,
      ((extract(epoch FROM a.wk - s.wk) / 604800))::int AS age, count(DISTINCT a."shopId")::int AS active
    FROM shops s LEFT JOIN act a ON a."shopId" = s.id AND a.wk >= s.wk
    GROUP BY 1, 3 ORDER BY 1, 3`;
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.cohort)) by.set(r.cohort, { cohort: r.cohort, size: 0, active: [] });
    const c = by.get(r.cohort);
    if (r.age === null) continue;
    c.active[r.age] = r.active;
  }
  const sizes = await prisma.$queryRaw`SELECT to_char(date_trunc('week', "createdAt" + interval '1 hour'), 'YYYY-MM-DD') AS cohort, count(*)::int AS size FROM "Shop" GROUP BY 1`;
  const size = new Map(sizes.map((r) => [r.cohort, r.size]));
  return [...by.values()].map((c) => ({ ...c, size: size.get(c.cohort) ?? 0, active: Array.from({ length: c.active.length }, (_, i) => c.active[i] ?? 0) }));
};

// --- Online payments, refunds, disputes ---------------------------------------------------------

const payments = async (days) => {
  const { from, to, fromDay, toDay } = window(days);
  const [byStatus, byChannel, byProvider, refunds, disputes, outcomes, payouts, failures, ready] = await Promise.all([
    prisma.$queryRaw`SELECT status::text AS k, count(*)::int AS c, sum("amountKobo")::bigint AS kobo FROM "PaymentAttempt" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
    prisma.$queryRaw`SELECT coalesce(channel, 'unknown') AS k, count(*)::int AS c, sum("amountKobo")::bigint AS kobo FROM "PaymentAttempt" WHERE status = 'SUCCESS' AND "paidAt" >= ${from} AND "paidAt" < ${to} GROUP BY 1`,
    prisma.$queryRaw`SELECT provider AS k, count(*)::int AS c FROM "PaymentAttempt" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
    prisma.$queryRaw`SELECT status::text AS k, count(*)::int AS c, sum("amountKobo")::bigint AS kobo FROM "Refund" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
    prisma.$queryRaw`SELECT status::text AS k, count(*)::int AS c FROM "Dispute" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
    prisma.$queryRaw`SELECT coalesce(outcome::text, 'PENDING') AS k, count(*)::int AS c, sum(coalesce("refundKobo",0))::bigint AS kobo FROM "Dispute" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
    prisma.$queryRaw`SELECT coalesce(provider, 'unknown') AS k, count(*)::int AS c FROM "ShopPayout" GROUP BY 1`,
    prisma.$queryRaw`SELECT coalesce(nullif("failureReason", ''), 'No reason given') AS k, count(*)::int AS c FROM "PaymentAttempt"
      WHERE status IN ('FAILED', 'ABANDONED') AND "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    prisma.shop.count({ where: { cardPayments: true, kycStatus: "VERIFIED" } }),
  ]);
  const money = (rows) => rows.map((r) => ({ k: r.k, c: r.c, kobo: n(r.kobo) }));
  const total = byStatus.reduce((a, r) => a + r.c, 0);
  const ok = byStatus.find((r) => r.k === "SUCCESS")?.c ?? 0;
  return {
    attempts: money(byStatus),
    successRate: total ? ok / total : null,
    channels: money(byChannel),
    providers: byProvider,
    refunds: money(refunds),
    disputes,
    disputeOutcomes: money(outcomes),
    payoutAccounts: payouts,
    failureReasons: failures,
    shopsTakingPayments: ready,
  };
};

// --- Buyers and the marketplace -----------------------------------------------------------------

// Map searches are counted per ~2 km square ("lat:lng" cell numbers). Name each square after the
// nearest shop's area so the list reads as places, with the square's centre for a map link.
const nameCells = async (rows) => {
  if (!rows.length) return rows;
  const shops = await prisma.shop.findMany({
    where: { latitude: { not: null }, longitude: { not: null }, area: { not: null } },
    select: { latitude: true, longitude: true, area: true, state: true },
  });
  return rows.map((r) => {
    const [a, b] = r.k.split(":").map(Number);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return { ...r, place: null, lat: null, lng: null };
    const lat = (a + 0.5) * CELL_DEG;
    const lng = (b + 0.5) * CELL_DEG;
    let best = null;
    for (const s of shops) {
      const d = (s.latitude - lat) ** 2 + ((s.longitude - lng) * Math.cos((lat * Math.PI) / 180)) ** 2;
      if (s.area && (!best || d < best.d)) best = { d, area: s.area, state: s.state };
    }
    // ~0.05° ≈ 5 km: further than that, "near X" would mislead.
    const place = best && Math.sqrt(best.d) < 0.05 ? `Near ${best.area}${best.state ? `, ${best.state}` : ""}` : null;
    return { ...r, place, lat: Math.round(lat * 1e4) / 1e4, lng: Math.round(lng * 1e4) / 1e4 };
  });
};

// From looking to paying, as times each step happened in the period (views come from the shop
// counters, cart and checkout from the app's tracking, orders and payments from the server).
const buyerJourney = async (from, to, fromDay, toDay) => {
  const [views] = await prisma.$queryRaw`SELECT
      coalesce(sum(count) FILTER (WHERE kind = 'STORE_VIEW'), 0)::int AS store,
      coalesce(sum(count) FILTER (WHERE kind = 'PRODUCT_VIEW'), 0)::int AS product
    FROM "ShopStat" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1`;
  const rows = await prisma.$queryRaw`SELECT name, count(*)::int AS c, count(DISTINCT coalesce("userId", "visitorId"))::int AS people FROM "AppEvent"
    WHERE name IN ('cart.add', 'checkout.start', 'checkout.failed', 'order.placed', 'payment.succeeded', 'payment.failed', 'payment.abandoned')
      AND "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`;
  const ev = Object.fromEntries(rows.map((r) => [r.name, r]));
  const c = (n) => ev[n]?.c ?? 0;
  return {
    steps: [
      { key: "store", label: "Store visits", value: views.store },
      { key: "product", label: "Product views", value: views.product },
      { key: "cart", label: "Added to cart", value: c("cart.add") },
      { key: "checkout", label: "Started checkout", value: c("checkout.start") },
      { key: "order", label: "Orders placed", value: c("order.placed") },
      { key: "paid", label: "Paid online", value: c("payment.succeeded") },
    ],
    shoppers: ev["cart.add"]?.people ?? 0,
    checkoutFailed: c("checkout.failed"),
    paymentsFailed: c("payment.failed"),
    paymentsAbandoned: c("payment.abandoned"),
  };
};

const marketplace = async (days) => {
  const { from, to, fromDay, toDay } = window(days);
  const [terms, zero, areas, counts, offers, requests, questions, carts] = await Promise.all([
    prisma.$queryRaw`SELECT term AS k, sum(count)::int AS c, sum("zeroCount")::int AS zero FROM "SearchStat" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1 ORDER BY 2 DESC LIMIT 30`,
    prisma.$queryRaw`SELECT term AS k, sum("zeroCount")::int AS c FROM "SearchStat" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1 HAVING sum("zeroCount") > 0 ORDER BY 2 DESC LIMIT 30`,
    prisma.$queryRaw`SELECT cell AS k, sum(count)::int AS c, sum("zeroCount")::int AS zero FROM "SearchAreaStat" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1 ORDER BY 2 DESC LIMIT 20`,
    prisma.$queryRaw`SELECT
        (SELECT count(*) FROM "SavedShop" WHERE NOT follow)::int AS saved_shops,
        (SELECT count(*) FROM "SavedShop" WHERE follow)::int AS follows,
        (SELECT count(*) FROM "WishlistItem")::int AS wishlist,
        (SELECT count(*) FROM "SavedCart")::int AS saved_carts,
        (SELECT count(*) FROM "PushSubscription")::int AS push_devices,
        (SELECT count(DISTINCT "userId") FROM "PushSubscription")::int AS push_users,
        (SELECT count(*) FROM "Review" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS reviews,
        (SELECT round(avg(rating)::numeric, 2) FROM "Review" WHERE "hiddenAt" IS NULL)::float AS avg_rating,
        (SELECT count(*) FROM "DailyPost" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS daily_posts,
        (SELECT count(*) FROM "DailyPost" WHERE "sharedAt" >= ${from} AND "sharedAt" < ${to})::int AS daily_posts_shared,
        (SELECT count(*) FROM "Referral")::int AS referrals,
        (SELECT count(*) FROM "Referral" WHERE status::text = 'QUALIFIED')::int AS referrals_qualified,
        (SELECT coalesce(sum("usedCount"), 0) FROM "DiscountCode")::int AS discount_uses,
        (SELECT count(*) FROM "FlashSale" WHERE "endsAt" >= ${from})::int AS flash_sales,
        (SELECT count(*) FROM "Invoice" WHERE "layawayDueAt" IS NOT NULL AND "createdAt" >= ${from} AND "createdAt" < ${to})::int AS layaway_orders,
        (SELECT count(*) FROM "Delivery" WHERE "assignedAt" >= ${from} AND "assignedAt" < ${to})::int AS deliveries,
        (SELECT count(*) FROM "Delivery" WHERE "deliveredAt" >= ${from} AND "deliveredAt" < ${to})::int AS delivered`,
    prisma.$queryRaw`SELECT status::text AS k, count(*)::int AS c FROM "Offer" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
    prisma.$queryRaw`SELECT status::text AS k, count(*)::int AS c FROM "MarketRequest" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
    prisma.$queryRaw`SELECT count(*)::int AS asked, count(*) FILTER (WHERE "answeredAt" IS NOT NULL)::int AS answered,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM "answeredAt" - "createdAt")) FILTER (WHERE "answeredAt" IS NOT NULL) AS median_secs
      FROM "ProductQuestion" WHERE "createdAt" >= ${from} AND "createdAt" < ${to}`,
    prisma.$queryRaw`SELECT count(*)::int AS c FROM "SavedCart" WHERE "updatedAt" >= ${from}`,
  ]);
  return {
    searchTerms: terms,
    zeroResultTerms: zero,
    searchAreas: await nameCells(areas),
    journey: await buyerJourney(from, to, fromDay, toDay),
    counts: { ...counts[0], active_carts: carts[0].c },
    offers,
    marketRequests: requests,
    questions: { asked: questions[0].asked, answered: questions[0].answered, medianAnswerSecs: questions[0].median_secs == null ? null : Math.round(questions[0].median_secs) },
  };
};

// --- Which seller tools get used ----------------------------------------------------------------

const operations = async (days) => {
  const { from, to, fromDay, toDay } = window(days);
  const [r] = await prisma.$queryRaw`SELECT
      (SELECT count(*) FROM "Shop")::int AS shops,
      (SELECT count(DISTINCT "shopId") FROM "ShopMember" WHERE status::text = 'ACTIVE')::int AS with_staff,
      (SELECT count(DISTINCT "shopId") FROM "Shift" WHERE "clockInAt" >= ${from})::int AS using_shifts,
      (SELECT count(DISTINCT "shopId") FROM "DayClose" WHERE "createdAt" >= ${from})::int AS closing_days,
      (SELECT count(*) FROM "DayClose" WHERE "createdAt" >= ${from})::int AS day_closes,
      (SELECT count(DISTINCT "shopId") FROM "StockCount" WHERE "createdAt" >= ${from})::int AS counting_stock,
      (SELECT count(DISTINCT "shopId") FROM "Expense" WHERE "createdAt" >= ${from})::int AS logging_expenses,
      (SELECT coalesce(sum("amountKobo"),0) FROM "Expense" WHERE "spentAt" >= ${from} AND "spentAt" < ${to})::bigint AS expenses_kobo,
      (SELECT count(DISTINCT "shopId") FROM "Purchase" WHERE "createdAt" >= ${from})::int AS logging_purchases,
      (SELECT coalesce(sum("totalKobo"),0) FROM "Purchase" WHERE "purchasedAt" >= ${from} AND "purchasedAt" < ${to})::bigint AS purchases_kobo,
      (SELECT count(DISTINCT "shopId") FROM "ShopDevice")::int AS shop_phones,
      (SELECT count(*) FROM "Customer")::int AS customers,
      (SELECT count(*) FROM "Invoice" WHERE status = 'UNPAID' AND "creditAt" IS NOT NULL)::int AS credit_open,
      (SELECT coalesce(sum("totalKobo" - "paidKobo"),0) FROM "Invoice" WHERE status = 'UNPAID' AND "creditAt" IS NOT NULL)::bigint AS credit_owed_kobo,
      (SELECT count(*) FROM "Invoice" WHERE status = 'UNPAID' AND "creditAt" IS NULL AND source = 'POS')::int AS invoices_unpaid,
      (SELECT count(*) FROM "Product" WHERE "isActive")::int AS products,
      (SELECT count(*) FROM "Product" p WHERE p."isActive" AND NOT EXISTS (SELECT 1 FROM "ProductImage" i WHERE i."productId" = p.id))::int AS products_no_photo,
      (SELECT count(*) FROM "Product" WHERE "isActive" AND quantity <= 3)::int AS products_low,
      (SELECT count(*) FROM "Product" WHERE "isActive" AND quantity = 0)::int AS products_out,
      (SELECT count(*) FROM "Invoice" WHERE status = 'CANCELLED' AND "cancelledAt" >= ${from} AND "cancelledAt" < ${to})::int AS cancelled,
      (SELECT count(*) FROM "ApprovalRequest" WHERE "createdAt" >= ${from})::int AS approvals,
      (SELECT count(*) FROM "IncomingTransfer" WHERE "receivedAt" >= ${from})::int AS incoming_transfers,
      (SELECT count(*) FROM "Notification" WHERE "createdAt" >= ${from} AND "createdAt" < ${to})::int AS notifications,
      (SELECT count(*) FROM "Notification" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} AND "readAt" IS NOT NULL)::int AS notifications_read`;
  const actions = await prisma.$queryRaw`SELECT action AS k, count(*)::int AS c FROM "ActivityLog" WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1 ORDER BY 2 DESC LIMIT 25`;
  return { ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v])), actions };
};


// --- Time in the app and who's around (from the app's own tracking) ---------------------------

const usage = async (days) => {
  const w = window(days);
  const { fromDay, toDay } = w;
  const ds = dayList(w);
  const [daily, totals, platforms, devices, pages, stickiness, signedIn] = await Promise.all([
    prisma.$queryRaw`SELECT to_char(day, 'YYYY-MM-DD') AS d, count(*)::int AS v, count("userId")::int AS users, sum(seconds)::bigint AS secs, sum("pageViews")::int AS views, sum(sessions)::int AS sessions
      FROM "UsageDay" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1`,
    prisma.$queryRaw`SELECT count(DISTINCT "visitorId")::int AS visitors, count(DISTINCT "userId")::int AS users, coalesce(sum(seconds),0)::bigint AS secs,
        coalesce(sum("pageViews"),0)::int AS views, coalesce(sum(sessions),0)::int AS sessions
      FROM "UsageDay" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1`,
    prisma.$queryRaw`SELECT coalesce(platform, 'web') AS k, count(DISTINCT "visitorId")::int AS c FROM "UsageDay" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1`,
    prisma.$queryRaw`SELECT coalesce(device, 'unknown') AS k, count(DISTINCT "visitorId")::int AS c FROM "UsageDay" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1`,
    prisma.$queryRaw`SELECT path AS k, count(*)::int AS c, count(DISTINCT "visitorId")::int AS visitors FROM "AppEvent"
      WHERE name = 'page_view' AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to} GROUP BY 1 ORDER BY 2 DESC LIMIT 40`,
    // Today's DAU, and distinct people over the last 7 and 30 days (signed-in accounts).
    prisma.$queryRaw`SELECT
        (SELECT count(*) FROM "UserActiveDay" WHERE day = ${toDay}::date)::int AS dau,
        (SELECT count(DISTINCT "userId") FROM "UserActiveDay" WHERE day > ${toDay}::date - 7)::int AS wau,
        (SELECT count(DISTINCT "userId") FROM "UserActiveDay" WHERE day > ${toDay}::date - 30)::int AS mau`,
    prisma.$queryRaw`SELECT to_char(day, 'YYYY-MM-DD') AS d, count(*)::int AS v FROM "UserActiveDay" WHERE day >= ${fromDay}::date AND day < ${toDay}::date + 1 GROUP BY 1`,
  ]);
  const t = totals[0];
  const secs = n(t.secs);
  return {
    days: ds,
    series: {
      visitors: fill(ds, daily),
      signedInVisitors: fill(ds, daily, "users"),
      activeAccounts: fill(ds, signedIn),
      minutes: fill(ds, daily, "secs").map((v) => Math.round(v / 60)),
      pageViews: fill(ds, daily, "views"),
      sessions: fill(ds, daily, "sessions"),
    },
    totals: {
      visitors: t.visitors,
      signedInUsers: t.users,
      minutes: Math.round(secs / 60),
      pageViews: t.views,
      sessions: t.sessions,
      avgMinutesPerVisitor: t.visitors ? Math.round(secs / 60 / t.visitors) : 0,
      avgSessionMinutes: t.sessions ? Math.round((secs / 60 / t.sessions) * 10) / 10 : 0,
    },
    stickiness: { ...stickiness[0], dauOverMau: stickiness[0].mau ? stickiness[0].dau / stickiness[0].mau : null },
    platforms,
    devices,
    pages,
  };
};

// --- Every tracked event: what happened, how often ----------------------------------------------

const events = async (days, name) => {
  const w = window(days);
  const ds = dayList(w);
  const [names, daily, clicks, logins, recent] = await Promise.all([
    prisma.$queryRaw`SELECT name AS k, count(*)::int AS c, count(DISTINCT coalesce("userId", "visitorId"))::int AS people FROM "AppEvent"
      WHERE "createdAt" >= ${w.from} AND "createdAt" < ${w.to} GROUP BY 1 ORDER BY 2 DESC`,
    name
      ? prisma.$queryRaw(Prisma.sql`SELECT ${day('"createdAt"')} AS d, count(*)::int AS v FROM "AppEvent" WHERE name = ${name} AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to} GROUP BY 1`)
      : [],
    prisma.$queryRaw`SELECT props->>'label' AS k, path, count(*)::int AS c FROM "AppEvent"
      WHERE name = 'click' AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 40`,
    prisma.$queryRaw`SELECT name AS k, coalesce(props->>'method', 'unknown') AS method, count(*)::int AS c FROM "AppEvent"
      WHERE name IN ('auth.login', 'auth.signup', 'auth.login_failed') AND "createdAt" >= ${w.from} AND "createdAt" < ${w.to} GROUP BY 1, 2 ORDER BY 3 DESC`,
    prisma.appEvent.findMany({
      where: name ? { name } : {},
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { name: true, path: true, props: true, platform: true, device: true, createdAt: true, userId: true },
    }),
  ]);
  return { names, daily: name ? { days: ds, values: fill(ds, daily) } : null, clicks, logins, recent };
};

// --- Is everything working? API speed and failures, app errors, emails, texts -------------------

const health = async (days) => {
  const w = window(Math.min(days, 30));
  const [routes, hourly, clientErrors, serverErrors, sends, vitals] = await Promise.all([
    prisma.$queryRaw`SELECT route AS k, sum(count)::int AS c, (sum("totalMs") / nullif(sum(count),0))::int AS avg_ms, max("maxMs")::int AS max_ms,
        sum(count) FILTER (WHERE status = 5)::int AS errors, sum(count) FILTER (WHERE status = 4)::int AS client_errors
      FROM "ApiStat" WHERE hour >= ${w.from} GROUP BY 1 ORDER BY 2 DESC LIMIT 60`,
    prisma.$queryRaw`SELECT to_char(hour + interval '1 hour', 'YYYY-MM-DD"T"HH24') AS h, sum(count)::int AS c,
        sum(count) FILTER (WHERE status = 5)::int AS errors, (sum("totalMs") / nullif(sum(count),0))::int AS avg_ms
      FROM "ApiStat" WHERE hour >= now() - interval '48 hours' GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw`SELECT props->>'message' AS k, count(*)::int AS c, max("createdAt") AS last, min(path) AS path FROM "AppEvent"
      WHERE name = 'client_error' AND "createdAt" >= ${w.from} GROUP BY 1 ORDER BY 2 DESC LIMIT 30`,
    prisma.$queryRaw`SELECT props->>'message' AS k, count(*)::int AS c, max("createdAt") AS last, min(path) AS path FROM "AppEvent"
      WHERE name = 'server.error' AND "createdAt" >= ${w.from} GROUP BY 1 ORDER BY 2 DESC LIMIT 30`,
    prisma.$queryRaw`SELECT name AS k, count(*)::int AS c FROM "AppEvent"
      WHERE name IN ('email.sent', 'email.failed', 'sms.sent', 'sms.failed', 'payment.webhook', 'payment.webhook_rejected', 'payment.started') AND "createdAt" >= ${w.from} GROUP BY 1`,
    // Page speed from real visits (Core Web Vitals): median and 75th percentile.
    prisma.$queryRaw`SELECT props->>'metric' AS k, count(*)::int AS c,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY (props->>'value')::float) AS p50,
        percentile_cont(0.75) WITHIN GROUP (ORDER BY (props->>'value')::float) AS p75
      FROM "AppEvent" WHERE name = 'web_vital' AND "createdAt" >= ${w.from} GROUP BY 1`,
  ]);
  const total = routes.reduce((a, r) => a + r.c, 0);
  const errors = routes.reduce((a, r) => a + (r.errors ?? 0), 0);
  return {
    requests: total,
    errorRate: total ? errors / total : null,
    routes: routes.map((r) => ({ ...r, errors: r.errors ?? 0, client_errors: r.client_errors ?? 0 })),
    slowest: [...routes].filter((r) => r.c >= 5).sort((a, b) => b.avg_ms - a.avg_ms).slice(0, 10),
    hourly: hourly.map((r) => ({ ...r, errors: r.errors ?? 0 })),
    clientErrors,
    serverErrors,
    sends: Object.fromEntries(sends.map((r) => [r.k, r.c])),
    vitals: vitals.map((r) => ({ k: r.k, c: r.c, p50: r.p50 == null ? null : Math.round(r.p50 * 1000) / 1000, p75: r.p75 == null ? null : Math.round(r.p75 * 1000) / 1000 })),
  };
};

// --- People -------------------------------------------------------------------------------------

const userSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  createdAt: true,
  emailVerifiedAt: true,
  googleId: true,
  passwordHash: true,
  _count: { select: { shops: true, memberships: true, reviews: true } },
};
const userRow = (u, lastActive) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  role: u.role,
  createdAt: u.createdAt,
  emailVerified: Boolean(u.emailVerifiedAt),
  google: Boolean(u.googleId),
  password: Boolean(u.passwordHash),
  shops: u._count.shops,
  memberships: u._count.memberships,
  reviews: u._count.reviews,
  lastActive: lastActive ?? null,
});

const lastActiveFor = async (ids) => {
  if (!ids.length) return new Map();
  const rows = await prisma.userActiveDay.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _max: { day: true } });
  return new Map(rows.map((r) => [r.userId, r._max.day]));
};

const listUsers = async ({ q, role, cursor, limit }) => {
  const where = {
    ...(role && { role }),
    ...(q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q.replace(/\s/g, "") } }] }),
  };
  const users = await prisma.user.findMany({
    where,
    select: userSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
  });
  const page = users.slice(0, limit);
  const last = await lastActiveFor(page.map((u) => u.id));
  return { users: page.map((u) => userRow(u, last.get(u.id))), nextCursor: users.length > limit ? page.at(-1).id : null, total: await prisma.user.count({ where }) };
};

const getUser = async (id) => {
  const u = await prisma.user.findUnique({ where: { id }, select: userSelect });
  if (!u) return null;
  const [shops, memberships, active, orders, events, usage] = await Promise.all([
    prisma.shop.findMany({ where: { ownerId: id }, select: { id: true, name: true, slug: true, status: true, kycStatus: true, createdAt: true } }),
    prisma.shopMember.findMany({ where: { userId: id }, select: { role: true, status: true, shop: { select: { id: true, name: true } } } }),
    prisma.userActiveDay.findMany({ where: { userId: id }, orderBy: { day: "desc" }, take: 60, select: { day: true } }),
    u.phone ? prisma.invoice.count({ where: { customerPhone: u.phone, source: "STOREFRONT" } }) : 0,
    prisma.appEvent.findMany({
      where: { userId: id },
      orderBy: { createdAt: "desc" },
      take: 80,
      select: { name: true, path: true, props: true, platform: true, device: true, createdAt: true },
    }),
    // Time in the app over the last 30 days, from every browser this account used.
    prisma.$queryRaw`SELECT coalesce(sum(seconds),0)::int AS secs, coalesce(sum("pageViews"),0)::int AS views, coalesce(sum(sessions),0)::int AS sessions,
        count(DISTINCT day)::int AS days, array_remove(array_agg(DISTINCT platform), NULL) AS platforms, array_remove(array_agg(DISTINCT device), NULL) AS devices
      FROM "UsageDay" WHERE "userId" = ${id} AND day > CURRENT_DATE - 30`,
  ]);
  return {
    user: userRow(u, active[0]?.day),
    shops,
    memberships,
    activeDays: active.map((a) => a.day),
    storefrontOrders: orders,
    events,
    usage: { minutes: Math.round(usage[0].secs / 60), pageViews: usage[0].views, sessions: usage[0].sessions, days: usage[0].days, platforms: usage[0].platforms, devices: usage[0].devices },
  };
};

module.exports = { overview, series, funnel, breakdowns, cohorts, payments, marketplace, operations, usage, events, health, listUsers, getUser };
