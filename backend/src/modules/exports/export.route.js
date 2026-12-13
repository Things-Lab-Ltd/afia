const express = require("express");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const validateRequest = require("../../middleware/validateRequest");
const service = require("./export.service");

// Mounted at /api/shops/:shopId/export (auth applied by the shop router).
const router = express.Router({ mergeParams: true });

// Access is checked before any byte is sent, so errors still come back as normal JSON.
const send = async (res, { filename, lines }) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
  await pipeline(Readable.from(lines()), res);
};

router.get("/sales.csv", validateRequest(service.rangeSchema, "query"), async (req, res) => {
  await send(res, await service.sales(req.params.shopId, req.user.id, req.validatedQuery));
});
router.get("/products.csv", async (req, res) => {
  await send(res, await service.products(req.params.shopId, req.user.id));
});
router.get("/expenses.csv", validateRequest(service.rangeSchema, "query"), async (req, res) => {
  await send(res, await service.expenses(req.params.shopId, req.user.id, req.validatedQuery));
});

module.exports = router;
