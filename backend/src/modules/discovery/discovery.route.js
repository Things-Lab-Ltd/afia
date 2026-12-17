const express = require("express");
const { recordMapSearch } = require("../stats/stats.service");
const { recordAreaSearch } = require("../stats/demand.service");
const validateRequest = require("../../middleware/validateRequest");
const { ENUGU_CENTER, SEARCH_RADII } = require("../../config/constants");
const { mapQuerySchema, nearbyQuerySchema, searchQuerySchema, catalogQuerySchema } = require("./discovery.schemas");
const service = require("./discovery.service");
const { searchCatalog } = require("./catalog.service");

// Mounted at /api/discover. Public; buyers don't need an account.
const router = express.Router();

// Without the buyer's location, search the whole country (measured from where Afia started, so
// Enugu shops still come first while that's where most shops are).
const withOrigin = (query) =>
  query.lat === undefined ? { ...query, ...ENUGU_CENTER, radius: SEARCH_RADII.all } : query;

// Distances only mean something from where the buyer actually is.
const withoutDistance = (located, rows) => (located ? rows : rows.map((r) => ({ ...r, distanceM: null })));

router.get("/map", validateRequest(mapQuerySchema, "query"), async (req, res) => {
  const { bbox, category } = req.validatedQuery;
  res.json({ shops: await service.shopsInBbox(bbox, category) });
});

router.get("/nearby", validateRequest(nearbyQuerySchema, "query"), async (req, res) => {
  const located = req.validatedQuery.lat !== undefined;
  res.json({ shops: withoutDistance(located, await service.nearbyShops(withOrigin(req.validatedQuery))) });
});

router.get("/search", validateRequest(searchQuerySchema, "query"), async (req, res) => {
  const query = withOrigin(req.validatedQuery);
  const [products, shops] = await Promise.all([service.searchProducts(query), service.searchShops(query)]);
  const found = products.length + shops.length > 0;
  recordMapSearch(query.q, found, req.get("user-agent"));
  // By area only when the buyer shared where they are (not the city-centre default).
  if (req.validatedQuery.lat !== undefined) recordAreaSearch(query.q, query.lat, query.lng, found, req.get("user-agent"));
  const located = req.validatedQuery.lat !== undefined;
  res.json({ products: withoutDistance(located, products), shops: withoutDistance(located, shops) });
});

// The search results page: products from walk-in shops and online stores, with filters.
// Without the buyer's location there's no distance limit.
router.get("/products", validateRequest(catalogQuerySchema, "query"), async (req, res) => {
  const query = req.validatedQuery;
  const result = await searchCatalog(query);
  if (query.q && query.page === 1) {
    const found = result.total + result.shops.length > 0;
    recordMapSearch(query.q, found, req.get("user-agent"));
    if (query.lat !== undefined) recordAreaSearch(query.q, query.lat, query.lng, found, req.get("user-agent"));
  }
  res.json(result);
});

module.exports = router;
