const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const { requireAuth, requirePersonalDevice } = require("../../middleware/auth.middleware");
const { MAX_PRICE_KOBO } = require("../products/product.schemas");
const service = require("./market.service");

const requestSchema = z
  .object({
    text: z.string().trim().min(3, "Say what you're looking for").max(300),
    categoryId: z.uuid().optional(),
    area: z.string().trim().max(80).optional(),
    latitude: z.number().min(4).max(8).optional(),
    longitude: z.number().min(6).max(9).optional(),
    maxPriceKobo: z.number().int().positive().max(MAX_PRICE_KOBO).optional(),
  })
  .refine((r) => (r.latitude == null) === (r.longitude == null), { message: "Location needs both latitude and longitude", path: ["latitude"] });
const responseSchema = z.object({
  message: z.string().trim().min(1, "Write a short reply").max(500),
  priceKobo: z.number().int().positive().max(MAX_PRICE_KOBO).optional(),
  productId: z.uuid().optional(),
});

// /api/me/market (signed-in buyer)
const buyerRouter = express.Router();
buyerRouter.use(requireAuth, requirePersonalDevice);
buyerRouter.get("/", async (req, res) => res.json({ requests: await service.myRequests(req.user) }));
buyerRouter.post("/", validateRequest(requestSchema), async (req, res) => res.status(201).json(await service.createRequest(req.user, req.body)));
buyerRouter.get("/:id", async (req, res) => res.json({ request: await service.getMine(req.user, req.params.id) }));
buyerRouter.post("/:id/close", async (req, res) => res.json(await service.closeMine(req.user, req.params.id)));

// /api/shops/:shopId/market-requests (question.answer)
const shopRouter = express.Router();
shopRouter.get("/:shopId/market-requests", async (req, res) => res.json({ requests: await service.shopRequests(req.params.shopId, req.user.id) }));
shopRouter.get("/:shopId/market-requests/:id", async (req, res) => res.json({ request: await service.shopRequest(req.params.shopId, req.user.id, req.params.id) }));
shopRouter.post("/:shopId/market-requests/:id/respond", validateRequest(responseSchema), async (req, res) =>
  res.json({ response: await service.respond(req.params.shopId, req.user, req.params.id, req.body) })
);

module.exports = { buyerRouter, shopRouter };
