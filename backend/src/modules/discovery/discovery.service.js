const { Prisma } = require("@prisma/client");
const prisma = require("../../config/prismaClient");
const { MAP_RESULT_LIMIT, SEARCH_RESULT_LIMIT } = require("../../config/constants");

// afia_text_score (see the fuzzy_search migration) of at least this counts as a match:
// every query word matched with a typo, or half the words matched exactly.
const MIN_TEXT_SCORE = 0.5;

// Escapes LIKE wildcards so a search for "50%" matches the text literally.
const escapeLike = (text) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

// Matches a category and its sub-categories, e.g. "fashion" also matches "fabrics".
const categoryFilter = (column, slug) =>
  slug
    ? Prisma.sql`AND ${Prisma.raw(column)} IN (
        SELECT c.id FROM "Category" c
        WHERE c.slug = ${slug} OR c."parentId" = (SELECT id FROM "Category" WHERE slug = ${slug})
      )`
    : Prisma.empty;

// The "Closed today" date, only while it is still in the future. Prisma keeps times as UTC without a
// zone, so compare with UTC "now" whatever the database's own zone is.
const closedColumn = Prisma.sql`CASE WHEN s."closedUntil" > (now() AT TIME ZONE 'UTC') THEN s."closedUntil" END AS "closedUntil"`;

const buyerPoint = (lat, lng) => Prisma.sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;

const shopsInBbox = ({ minLng, minLat, maxLng, maxLat }, category) =>
  prisma.$queryRaw`
    SELECT s.id, s.name, s.slug, s.latitude, s.longitude, s.status, s."logoUrl", s.area, s.state,
           ${closedColumn},
           c.slug AS "categorySlug"
    FROM "Shop" s
    LEFT JOIN "Category" c ON c.id = s."categoryId"
    WHERE s.status <> 'SUSPENDED' AND s.type = 'PHYSICAL'
      AND s.location && ST_MakeEnvelope(${minLng}, ${minLat}, ${maxLng}, ${maxLat}, 4326)::geography
      ${categoryFilter('s."categoryId"', category)}
    LIMIT ${MAP_RESULT_LIMIT}
  `;

const nearbyShops = ({ lat, lng, radius, category }) =>
  prisma.$queryRaw`
    SELECT s.id, s.name, s.slug, s.latitude, s.longitude, s.status, s."logoUrl", s.area, s.state, s.landmark,
           s.building, s.line, s."shopNumber",
           ${closedColumn},
           c.slug AS "categorySlug", c.name AS "categoryName",
           ROUND(ST_Distance(s.location, ${buyerPoint(lat, lng)})::numeric)::int AS "distanceM"
    FROM "Shop" s
    LEFT JOIN "Category" c ON c.id = s."categoryId"
    WHERE s.status <> 'SUSPENDED' AND s.type = 'PHYSICAL'
      AND ST_DWithin(s.location, ${buyerPoint(lat, lng)}, ${radius})
      ${categoryFilter('s."categoryId"', category)}
    ORDER BY s.location <-> ${buyerPoint(lat, lng)}
    LIMIT ${SEARCH_RESULT_LIMIT}
  `;

// Ranking (see PRD): 0.6 * closeness + 0.3 * text match + 0.1 * in stock; verified shops break ties.
const searchProducts = ({ q, lat, lng, radius, category }) => {
  const like = `%${escapeLike(q)}%`;
  return prisma.$queryRaw`
    WITH matches AS (
      SELECT p.id, p.name, p."priceKobo", p."priceMode", p.quantity,
             s.id AS "shopId", s.name AS "shopName", s.slug AS "shopSlug", s.status AS "shopStatus",
             s.latitude, s.longitude, s.area, s.state,
             ST_Distance(s.location, ${buyerPoint(lat, lng)}) AS distance,
             CASE WHEN p.name ILIKE ${like} THEN 1.0 ELSE afia_text_score(${q}, p.name) END AS text_score
      FROM "Product" p
      JOIN "Shop" s ON s.id = p."shopId"
      WHERE p."isActive"
        AND s.status <> 'SUSPENDED' AND s.type = 'PHYSICAL'
        AND ST_DWithin(s.location, ${buyerPoint(lat, lng)}, ${radius})
        AND (
          p.name ILIKE ${like}
          OR afia_text_score(${q}, p.name) >= ${MIN_TEXT_SCORE}
          OR to_tsvector('english', p.name || ' ' || coalesce(p.description, '')) @@ plainto_tsquery('english', ${q})
        )
        ${categoryFilter('p."categoryId"', category)}
    )
    SELECT m.id, m.name, m."priceKobo", m."priceMode", m.quantity,
           m."shopId", m."shopName", m."shopSlug", m."shopStatus", m.latitude, m.longitude, m.area, m.state,
           ROUND(m.distance::numeric)::int AS "distanceM",
           (SELECT i.url FROM "ProductImage" i WHERE i."productId" = m.id ORDER BY i.position LIMIT 1) AS "imageUrl"
    FROM matches m
    ORDER BY 0.6 * GREATEST(0, 1 - m.distance / ${radius})
           + 0.3 * m.text_score
           + 0.1 * (CASE WHEN m.quantity > 0 THEN 1 ELSE 0 END) DESC,
             (m."shopStatus" = 'VERIFIED') DESC,
             m.distance ASC
    LIMIT ${SEARCH_RESULT_LIMIT}
  `;
};

const searchShops = ({ q, lat, lng, radius, category }) => {
  const like = `%${escapeLike(q)}%`;
  return prisma.$queryRaw`
    SELECT s.id, s.name, s.slug, s.latitude, s.longitude, s.status, s."logoUrl", s.area, s.state,
           s.building, s.line, s."shopNumber",
           ${closedColumn},
           ROUND(ST_Distance(s.location, ${buyerPoint(lat, lng)})::numeric)::int AS "distanceM"
    FROM "Shop" s
    WHERE s.status <> 'SUSPENDED' AND s.type = 'PHYSICAL'
      AND ST_DWithin(s.location, ${buyerPoint(lat, lng)}, ${radius})
      AND (s.name ILIKE ${like} OR afia_text_score(${q}, s.name) >= ${MIN_TEXT_SCORE})
      ${categoryFilter('s."categoryId"', category)}
    ORDER BY (s.name ILIKE ${like}) DESC, s.location <-> ${buyerPoint(lat, lng)}
    LIMIT 10
  `;
};

module.exports = { shopsInBbox, nearbyShops, searchProducts, searchShops, escapeLike };
