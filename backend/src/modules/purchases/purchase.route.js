const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const schemas = require("./purchase.schemas");
const service = require("./purchase.service");

// Mounted at /api/shops/:shopId (auth applied by the shop router).
const router = express.Router({ mergeParams: true });

router.get("/suppliers", async (req, res) => {
  res.json(await service.listSuppliers(req.params.shopId, req.user.id));
});
router.post("/suppliers", validateRequest(schemas.supplierSchema), async (req, res) => {
  res.status(201).json({ supplier: await service.createSupplier(req.params.shopId, req.user, req.body) });
});
router.put("/suppliers/:supplierId", validateRequest(schemas.supplierSchema), async (req, res) => {
  res.json({ supplier: await service.updateSupplier(req.params.shopId, req.params.supplierId, req.user, req.body) });
});
router.get("/purchases", validateRequest(schemas.listPurchasesSchema, "query"), async (req, res) => {
  res.json(await service.listPurchases(req.params.shopId, req.user.id, req.validatedQuery));
});
router.post("/purchases", validateRequest(schemas.createPurchaseSchema), async (req, res) => {
  res.status(201).json({ purchase: await service.createPurchase(req.params.shopId, req.user, req.body) });
});
router.get("/purchases/:purchaseId", async (req, res) => {
  res.json({ purchase: await service.getPurchase(req.params.shopId, req.params.purchaseId, req.user.id) });
});
router.post("/purchases/:purchaseId/payments", validateRequest(schemas.supplierPaymentSchema), async (req, res) => {
  res.status(201).json({ purchase: await service.paySupplier(req.params.shopId, req.params.purchaseId, req.user, req.body) });
});

module.exports = router;
