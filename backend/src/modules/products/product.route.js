const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const AppError = require("../../utils/AppError");
const upload = require("../../middleware/upload.middleware");
const { UPLOADS } = require("../../config/constants");
const { createProductSchema, updateProductSchema } = require("./product.schemas");
const { stockSchema } = require("../sales/invoice.schemas");
const salesController = require("../sales/sales.controller");
const service = require("./product.service");
const controller = require("./product.controller");

// Owner routes, mounted at /api/shops/:shopId/products (auth applied by the shop router).
const router = express.Router({ mergeParams: true });

router.get("/", controller.list);
// A new product and its photos come in one request (multipart: the product as JSON in "data", the
// photos in "images"), so they're saved together or not at all. Plain JSON without photos still works.
const productDetails = (req, res, next) => {
  if (!req.is("multipart/form-data")) return next();
  try {
    req.body = JSON.parse(req.body?.data ?? "");
  } catch {
    return next(new AppError(400, "The product details didn't come through. Please try again."));
  }
  next();
};
router.post("/", upload.array("images", UPLOADS.maxImagesPerProduct), productDetails, validateRequest(createProductSchema), controller.create);
// Bulk import from a CSV (the file is sent as text, up to about 1 MB).
const { z } = require("zod");
const importSchema = z.object({ csv: z.string().min(1, "Choose a file").max(1_000_000, "The file is too big. Import up to 1,000 products at a time."), includeDuplicates: z.boolean().default(false) });
router.get("/import/template", (req, res) => {
  res.type("text/csv").attachment("afia-products.csv").send(require("./import.service").template());
});
router.post("/import/preview", validateRequest(importSchema), async (req, res) => {
  res.json(await require("./import.service").previewImport(req.params.shopId, req.user.id, req.body));
});
router.post("/import", validateRequest(importSchema), async (req, res) => {
  res.json(await require("./import.service").runImport(req.params.shopId, req.user, req.body));
});
// Price freshness: products whose price nobody has touched for a while, and "still right".
router.get("/stale-prices", async (req, res) => {
  res.json({ products: await service.stalePrices(req.params.shopId, req.user.id) });
});
router.post("/:productId/confirm-price", async (req, res) => {
  res.json(await service.confirmPrice(req.params.shopId, req.user, req.params.productId));
});

// Suggested details from a photo (AI). One image; nothing is saved.
router.get("/from-photo", (req, res) => res.json(require("../ai/photo.service").aiStatus()));
router.post("/from-photo", upload.single("image"), async (req, res) => {
  res.json({ suggestion: await require("../ai/photo.service").productFromPhoto(req.params.shopId, req.user.id, req.file) });
});
router.get("/barcode/:code", async (req, res) => {
  res.json(await service.findByBarcode(req.params.shopId, req.user.id, req.params.code));
});
router.get("/:productId", controller.get);
router.patch("/:productId", validateRequest(updateProductSchema), controller.update);
router.delete("/:productId", controller.remove);
router.post("/:productId/images", upload.array("images", UPLOADS.maxImagesPerProduct), controller.addImages);
router.delete("/:productId/images/:imageId", controller.removeImage);
router.post("/:productId/stock", validateRequest(stockSchema), salesController.stock);

module.exports = router;
