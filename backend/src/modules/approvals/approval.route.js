const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const { createApprovalSchema, decideSchema, rejectSchema, listApprovalsSchema } = require("./approval.schemas");
const service = require("./approval.service");

// Mounted at /api/shops/:shopId/approvals (auth applied by the shop router).
// Permissions are checked in the service, per request type.
const router = express.Router({ mergeParams: true });

router.get("/", validateRequest(listApprovalsSchema, "query"), async (req, res) => {
  res.json(await service.listRequests(req.params.shopId, req.user.id, req.validatedQuery));
});
router.post("/", validateRequest(createApprovalSchema), async (req, res) => {
  res.status(201).json({ request: await service.createRequest(req.params.shopId, req.user, req.body) });
});
router.get("/:approvalId", async (req, res) => {
  res.json({ request: await service.getRequest(req.params.shopId, req.params.approvalId, req.user.id) });
});
router.post("/:approvalId/approve", validateRequest(decideSchema), async (req, res) => {
  res.json({ request: await service.approve(req.params.shopId, req.params.approvalId, req.user, req.body) });
});
router.post("/:approvalId/reject", validateRequest(rejectSchema), async (req, res) => {
  res.json({ request: await service.reject(req.params.shopId, req.params.approvalId, req.user, req.body) });
});
router.post("/:approvalId/withdraw", async (req, res) => {
  res.json({ request: await service.withdraw(req.params.shopId, req.params.approvalId, req.user) });
});

module.exports = router;
