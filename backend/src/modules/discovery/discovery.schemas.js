const { z } = require("zod");
const { parseBbox, radiusToMeters } = require("../../utils/geo");

const lat = z.coerce.number().min(-90).max(90);
const lng = z.coerce.number().min(-180).max(180);
const categorySlug = z.string().regex(/^[a-z0-9-]+$/).max(80).optional();

const radius = z
  .string()
  .optional()
  .transform((value, ctx) => {
    const meters = radiusToMeters(value);
    if (meters === null) {
      ctx.addIssue({ code: "custom", message: "radius must be 1, 3, 5, 10 or all" });
      return z.NEVER;
    }
    return meters;
  });

const point = { lat: lat.optional(), lng: lng.optional() };
const pointPair = (q) => (q.lat === undefined) === (q.lng === undefined);
const pairMessage = { message: "Send lat and lng together", path: ["lng"] };

const mapQuerySchema = z.object({
  bbox: z.string().transform((value, ctx) => {
    const bbox = parseBbox(value);
    if (!bbox) {
      ctx.addIssue({ code: "custom", message: "bbox must be minLng,minLat,maxLng,maxLat" });
      return z.NEVER;
    }
    return bbox;
  }),
  category: categorySlug,
});

const nearbyQuerySchema = z.object({ ...point, radius, category: categorySlug }).refine(pointPair, pairMessage);

const searchQuerySchema = z
  .object({
    q: z.string().trim().min(2, "Search for at least 2 characters").max(80),
    ...point,
    radius,
    category: categorySlug,
  })
  .refine(pointPair, pairMessage);

// "1"/"true" turns a filter on; anything else (or nothing) leaves it off.
const flag = z
  .enum(["1", "true", "0", "false"])
  .optional()
  .transform((v) => v === "1" || v === "true");
// Whole kobo; the web app sends naira × 100.
const kobo = z.coerce.number().int().min(0).max(1e13).optional();

// The search results page: products from walk-in shops and online stores, with filters.
const catalogQuerySchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(80)
      .optional()
      .transform((v) => v || undefined),
    category: categorySlug,
    minPrice: kobo,
    maxPrice: kobo,
    seller: z.enum(["all", "online", "physical"]).default("all"),
    inStock: flag,
    verified: flag,
    sort: z.enum(["best", "price_asc", "price_desc", "nearest"]).default("best"),
    ...point,
    radius,
    page: z.coerce.number().int().min(1).max(20).default(1),
  })
  .refine(pointPair, pairMessage)
  .refine((v) => !v.q || v.q.length >= 2, { message: "Search for at least 2 characters", path: ["q"] })
  .refine((v) => v.q || v.category, { message: "Type what you're looking for, or pick a category", path: ["q"] })
  .refine((v) => v.minPrice === undefined || v.maxPrice === undefined || v.minPrice <= v.maxPrice, {
    message: "The lowest price can't be more than the highest",
    path: ["maxPrice"],
  })
  .refine((v) => v.sort !== "nearest" || v.lat !== undefined, { message: "Turn on location to sort by distance", path: ["sort"] });

module.exports = { mapQuerySchema, nearbyQuerySchema, searchQuerySchema, catalogQuerySchema };
