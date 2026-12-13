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

module.exports = { mapQuerySchema, nearbyQuerySchema, searchQuerySchema };
