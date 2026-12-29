const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const service = require("./collection.service");

// A shop's own product categories. Mounted at /api/shops/:shopId/collections (auth from the shop router).
const router = express.Router({ mergeParams: true });

const name = z.string().trim().min(1, "Give the category a name").max(40, "Keep the name under 40 letters");
const createSchema = z.object({ name });
const saveSchema = z.object({
  collections: z.array(z.object({ id: z.uuid().optional(), name })).max(service.MAX_COLLECTIONS),
});

router.get("/", async (req, res) => {
  res.json({ collections: await service.listCollections(req.params.shopId, req.user.id) });
});
router.post("/", validateRequest(createSchema), async (req, res) => {
  res.status(201).json({ collection: await service.createCollection(req.params.shopId, req.user, req.body.name) });
});
router.put("/", validateRequest(saveSchema), async (req, res) => {
  res.json({ collections: await service.saveCollections(req.params.shopId, req.user, req.body.collections) });
});

module.exports = router;
