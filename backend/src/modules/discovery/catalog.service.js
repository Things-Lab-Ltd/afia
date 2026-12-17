const { Prisma } = require("@prisma/client");
const prisma = require("../../config/prismaClient");
const { escapeLike } = require("./discovery.service");

// The search results page: products and shops from walk-in shops *and* online stores, filtered and
// sorted. The map (discovery.service) keeps to shops with a pin.

const PAGE_SIZE = 24;
const RELATED_LIMIT = 12;
const SHOP_LIMIT = 10;
// Same bar as the map search (see the fuzzy_search migration).
const MIN_TEXT_SCORE = 0.5;

// Prisma keeps times as UTC without a zone, so compare with UTC "now" whatever the database's zone is.
const NOW = Prisma.raw(`(now() AT TIME ZONE 'UTC')`);

const point = (lat, lng) => Prisma.sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;

// Matches a category and its sub-categories.
const inCategory = (column, slug) =>
  slug
    ? Prisma.sql`AND ${Prisma.raw(column)} IN (
        SELECT c.id FROM "Category" c
        WHERE c.slug = ${slug} OR c."parentId" = (SELECT id FROM "Category" WHERE slug = ${slug})
      )`
    : Prisma.empty;

// Shop-level filters shared by products and shops. With the buyer's location, walk-in shops must be
// within the distance they chose; online stores deliver, so they're always in.
const shopFilters = ({ seller, verified, here, radius }) => Prisma.sql`
  s.status <> 'SUSPENDED'
  ${seller === "online" ? Prisma.sql`AND s.type = 'ONLINE'` : seller === "physical" ? Prisma.sql`AND s.type = 'PHYSICAL'` : Prisma.empty}
  ${verified ? Prisma.sql`AND s.status = 'VERIFIED'` : Prisma.empty}
  ${here ? Prisma.sql`AND (s.type = 'ONLINE' OR ST_DWithin(s.location, ${here}, ${radius}))` : Prisma.empty}`;

const textMatch = (q) => {
  const like = `%${escapeLike(q)}%`;
  return Prisma.sql`(
    p.name ILIKE ${like}
    OR afia_text_score(${q}, p.name) >= ${MIN_TEXT_SCORE}
    OR to_tsvector('english', p.name || ' ' || coalesce(p.description, '')) @@ plainto_tsquery('english', ${q})
  )`;
};

// One page of products. `match` decides which products count (the search words, or "related").
// Prices are what the buyer pays now: the lowest option price, less any flash sale running, rounded
// to the kobo exactly as the store and checkout do (lib/pricing.ts, promotions/flash.js).
const productPage = async (filters, { match, textScore, orderBy, limit, offset }) => {
  const { category, minPrice, maxPrice, inStock, here } = filters;
  const rows = await prisma.$queryRaw`
    WITH base AS (
      SELECT p.id, p.name, p."priceMode", p.quantity, p.negotiable, p."categoryId", p."createdAt",
             s.id AS "shopId", s.name AS "shopName", s.slug AS "shopSlug", s.subdomain AS "shopSubdomain",
             s.type AS "shopType", s.status AS "shopStatus", s.area AS "shopArea", s.state AS "shopState", s."logoUrl" AS "shopLogoUrl",
             s.building AS "shopBuilding", s.line AS "shopLine", s."shopNumber" AS "shopNumber",
             s."acceptsOrders",
             CASE WHEN s."closedUntil" > ${NOW} THEN s."closedUntil" END AS "closedUntil",
             ${here ? Prisma.sql`CASE WHEN s.type = 'PHYSICAL' THEN ST_Distance(s.location, ${here}) END` : Prisma.sql`NULL::float8`} AS distance,
             ${textScore} AS text_score,
             v.n > 0 AS "hasVariants",
             CASE WHEN p."priceMode" = 'SHOWN' THEN LEAST(p."priceKobo", v.lo) END AS list_lo,
             CASE WHEN p."priceMode" = 'SHOWN' THEN GREATEST(p."priceKobo", v.hi) END AS list_hi,
             f.bps, f."endsAt" AS sale_ends
      FROM "Product" p
      JOIN "Shop" s ON s.id = p."shopId"
      CROSS JOIN LATERAL (
        SELECT COUNT(*)::int AS n, MIN(pv."priceKobo") AS lo, MAX(pv."priceKobo") AS hi
        FROM "ProductVariant" pv WHERE pv."productId" = p.id AND pv."isActive"
      ) v
      LEFT JOIN LATERAL (
        SELECT fs."percentBps" AS bps, fs."endsAt"
        FROM "FlashSaleItem" fi JOIN "FlashSale" fs ON fs.id = fi."saleId"
        WHERE fi."productId" = p.id AND fs."shopId" = p."shopId" AND fs."startsAt" <= ${NOW} AND fs."endsAt" > ${NOW}
        ORDER BY fs."percentBps" DESC LIMIT 1
      ) f ON true
      WHERE p."isActive" AND ${shopFilters(filters)}
        AND ${match}
        ${inCategory('p."categoryId"', category)}
        ${inStock ? Prisma.sql`AND p.quantity > 0` : Prisma.empty}
    ),
    priced AS (
      SELECT b.*,
             CASE WHEN b.list_lo IS NOT NULL THEN ROUND(b.list_lo::numeric * (10000 - coalesce(b.bps, 0)) / 10000)::bigint END AS price
      FROM base b
    )
    SELECT b.*, COUNT(*) OVER () AS total,
           (SELECT i.url FROM "ProductImage" i WHERE i."productId" = b.id ORDER BY i.position LIMIT 1) AS "imageUrl"
    FROM priced b
    WHERE TRUE
      ${minPrice !== undefined ? Prisma.sql`AND b.price >= ${minPrice}` : Prisma.empty}
      ${maxPrice !== undefined ? Prisma.sql`AND b.price <= ${maxPrice}` : Prisma.empty}
    ORDER BY ${orderBy}, b.id
    LIMIT ${limit} OFFSET ${offset}
  `;
  return {
    total: rows.length ? Number(rows[0].total) : 0,
    products: rows.map((r) => ({
      id: r.id,
      name: r.name,
      priceMode: r.priceMode,
      // What it costs now (the lowest option, after any sale); null when the shop asks buyers to call.
      priceKobo: r.price,
      // Before the sale, to show struck through; null when there's no sale.
      wasKobo: r.bps && r.list_lo != null ? r.list_lo : null,
      priceVaries: r.list_lo != null && r.list_hi != null && r.list_lo !== r.list_hi,
      sale: r.bps ? { percentBps: r.bps, endsAt: r.sale_ends } : null,
      quantity: r.quantity,
      hasVariants: r.hasVariants,
      negotiable: r.negotiable,
      categoryId: r.categoryId,
      imageUrl: r.imageUrl,
      distanceM: r.distance == null ? null : Math.round(r.distance),
      shop: {
        id: r.shopId,
        name: r.shopName,
        slug: r.shopSlug,
        subdomain: r.shopSubdomain,
        type: r.shopType,
        status: r.shopStatus,
        area: r.shopArea,
        state: r.shopState,
        // Where to find it in person: market or plaza, line, shop number (walk-in shops).
        building: r.shopBuilding,
        line: r.shopLine,
        shopNumber: r.shopNumber,
        logoUrl: r.shopLogoUrl,
        acceptsOrders: r.acceptsOrders,
        closedUntil: r.closedUntil,
      },
    })),
  };
};

// Best match: the words first, then in stock, a verified shop and closeness. Without search words
// (a category on its own) the newest come first after stock and checks.
const ORDER = {
  best: (closeness) => Prisma.sql`0.6 * b.text_score + 0.2 * (CASE WHEN b.quantity > 0 THEN 1 ELSE 0 END)
      + 0.1 * (CASE WHEN b."shopStatus" = 'VERIFIED' THEN 1 ELSE 0 END) + 0.1 * ${closeness} DESC, b."createdAt" DESC`,
  price_asc: () => Prisma.sql`b.price ASC NULLS LAST`,
  price_desc: () => Prisma.sql`b.price DESC NULLS LAST`,
  nearest: () => Prisma.sql`b.distance ASC NULLS LAST, b.text_score DESC`,
};

const searchShops = ({ q, category, ...filters }) => {
  const { here } = filters;
  const like = q ? `%${escapeLike(q)}%` : null;
  return prisma.$queryRaw`
    SELECT s.id, s.name, s.slug, s.subdomain, s.type, s.status, s."logoUrl", s.area, s.state, s.building, s.line, s."shopNumber",
           CASE WHEN s."closedUntil" > ${NOW} THEN s."closedUntil" END AS "closedUntil",
           c.name AS "categoryName",
           ${here ? Prisma.sql`CASE WHEN s.type = 'PHYSICAL' THEN ROUND(ST_Distance(s.location, ${here})::numeric)::int END` : Prisma.sql`NULL::int`} AS "distanceM",
           (SELECT COUNT(*)::int FROM "Product" p WHERE p."shopId" = s.id AND p."isActive") AS "productCount"
    FROM "Shop" s
    LEFT JOIN "Category" c ON c.id = s."categoryId"
    WHERE ${shopFilters(filters)}
      ${q ? Prisma.sql`AND (s.name ILIKE ${like} OR afia_text_score(${q}, s.name) >= ${MIN_TEXT_SCORE})` : Prisma.empty}
      ${inCategory('s."categoryId"', category)}
    ORDER BY ${q ? Prisma.sql`(s.name ILIKE ${like}) DESC,` : Prisma.empty} (s.status = 'VERIFIED') DESC, s.name
    LIMIT ${SHOP_LIMIT}
  `;
};

// The results page. Shops and "related" come with the first page only.
const searchCatalog = async (query) => {
  const { q, lat, lng, page, sort } = query;
  const filters = { ...query, here: lat !== undefined ? point(lat, lng) : null };
  const closeness = filters.here
    ? Prisma.sql`(CASE WHEN b."shopType" = 'ONLINE' THEN 0.5 ELSE GREATEST(0, 1 - b.distance / ${query.radius}) END)`
    : Prisma.sql`0`;
  const like = q ? `%${escapeLike(q)}%` : null;
  const textScore = q ? Prisma.sql`CASE WHEN p.name ILIKE ${like} THEN 1.0 ELSE afia_text_score(${q}, p.name) END` : Prisma.sql`0::float8`;

  const [main, shops] = await Promise.all([
    productPage(filters, {
      match: q ? textMatch(q) : Prisma.sql`TRUE`,
      textScore,
      orderBy: ORDER[sort](closeness),
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),
    page === 1 ? searchShops(filters) : [],
  ]);

  // Related: other products in the same categories as the best matches, that the words didn't find.
  let related = [];
  const categoryIds = [...new Set(main.products.slice(0, 8).map((p) => p.categoryId).filter(Boolean))];
  if (page === 1 && q && categoryIds.length) {
    related = (
      await productPage(
        { ...filters, minPrice: undefined, maxPrice: undefined, category: undefined, inStock: true },
        {
          match: Prisma.sql`p."categoryId" IN (${Prisma.join(categoryIds)}) AND NOT ${textMatch(q)}`,
          textScore: Prisma.sql`0::float8`,
          orderBy: ORDER.best(closeness),
          limit: RELATED_LIMIT,
          offset: 0,
        }
      )
    ).products;
  }

  return {
    products: main.products,
    total: main.total,
    page,
    pageSize: PAGE_SIZE,
    hasMore: page * PAGE_SIZE < main.total && page < 20,
    shops,
    related,
  };
};

module.exports = { searchCatalog, PAGE_SIZE };
