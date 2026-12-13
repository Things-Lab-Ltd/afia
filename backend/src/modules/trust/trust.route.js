const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const { requireAuth, requirePersonalDevice } = require("../../middleware/auth.middleware");
const s = require("./trust.schemas");
const reviews = require("./review.service");
const disputes = require("./dispute.service");
const reports = require("./report.service");
const delivery = require("./delivery.service");

// /api/me/... (signed-in buyer, own phone).
const buyerRouter = express.Router();
buyerRouter.use(requireAuth, requirePersonalDevice);
buyerRouter.post("/reviews", validateRequest(s.reviewSchema), async (req, res) => {
  res.json({ review: await reviews.writeReview(req.user, req.body) });
});
buyerRouter.get("/reviews/:token", async (req, res) => {
  res.json({ review: await reviews.myReview(req.user, req.params.token) });
});
buyerRouter.get("/disputes", async (req, res) => {
  res.json({ disputes: await disputes.myDisputes(req.user) });
});
buyerRouter.post("/disputes", validateRequest(s.disputeSchema), async (req, res) => {
  res.status(201).json({ dispute: await disputes.openDispute(req.user, req.body) });
});
buyerRouter.get("/disputes/:id", async (req, res) => {
  res.json({ dispute: await disputes.getMine(req.user, req.params.id) });
});
buyerRouter.post("/disputes/:id/messages", validateRequest(s.messageSchema), async (req, res) => {
  res.json({ dispute: await disputes.buyerMessage(req.user, req.params.id, req.body.body) });
});
buyerRouter.post("/disputes/:id/escalate", async (req, res) => {
  res.json({ dispute: await disputes.buyerEscalate(req.user, req.params.id) });
});
buyerRouter.post("/disputes/:id/withdraw", async (req, res) => {
  res.json({ dispute: await disputes.withdraw(req.user, req.params.id) });
});
buyerRouter.post("/reports", validateRequest(s.reportSchema), async (req, res) => {
  res.status(201).json({ report: await reports.reportVendor(req.user, req.body) });
});

// /api/shops/... (signed in).
const shopRouter = express.Router();
shopRouter.get("/:shopId/reviews", async (req, res) => {
  res.json(await reviews.shopReviews(req.params.shopId, req.user.id, req.query.cursor));
});
shopRouter.put("/:shopId/reviews/:reviewId/reply", validateRequest(s.replySchema), async (req, res) => {
  res.json({ review: await reviews.replyToReview(req.params.shopId, req.params.reviewId, req.user, req.body) });
});
shopRouter.get("/:shopId/disputes", async (req, res) => {
  res.json({ disputes: await disputes.shopDisputes(req.params.shopId, req.user.id, { open: req.query.open === "1" }) });
});
shopRouter.get("/:shopId/disputes/:id", async (req, res) => {
  res.json({ dispute: await disputes.shopDispute(req.params.shopId, req.user.id, req.params.id) });
});
shopRouter.post("/:shopId/disputes/:id/messages", validateRequest(s.messageSchema), async (req, res) => {
  res.json({ dispute: await disputes.shopMessage(req.params.shopId, req.user, req.params.id, req.body.body) });
});
shopRouter.post("/:shopId/disputes/:id/escalate", async (req, res) => {
  res.json({ dispute: await disputes.shopEscalate(req.params.shopId, req.user, req.params.id) });
});
shopRouter.post("/:shopId/disputes/:id/resolve", validateRequest(s.resolveSchema), async (req, res) => {
  res.json({ dispute: await disputes.shopResolve(req.params.shopId, req.user, req.params.id, req.body) });
});
shopRouter.get("/:shopId/orders/:invoiceId/delivery", async (req, res) => {
  res.json({ delivery: await delivery.getDelivery(req.params.shopId, req.params.invoiceId, req.user.id) });
});
shopRouter.put("/:shopId/orders/:invoiceId/delivery", validateRequest(s.riderSchema), async (req, res) => {
  res.json(await delivery.assignRider(req.params.shopId, req.params.invoiceId, req.user, req.body));
});

// /api/public/... (no sign-in).
const publicRouter = express.Router();
publicRouter.get("/shops/:slug/reviews", async (req, res) => {
  res.json(await reviews.publicReviews(req.params.slug, req.query.cursor));
});
publicRouter.get("/deliveries/:token", async (req, res) => {
  res.json({ delivery: await delivery.riderView(req.params.token) });
});
publicRouter.post("/deliveries/:token/status", validateRequest(s.riderStatusSchema), async (req, res) => {
  res.json({ delivery: await delivery.riderUpdate(req.params.token, req.body) });
});

// /api/admin/... (Afia staff; the admin router checks).
const adminRouter = express.Router();
adminRouter.get("/disputes", async (req, res) => {
  const status = ["OPEN", "SELLER_REPLIED", "ESCALATED", "RESOLVED"].includes(req.query.status) ? req.query.status : undefined;
  res.json({ disputes: await disputes.adminList({ status }) });
});
adminRouter.get("/disputes/:id", async (req, res) => {
  res.json({ dispute: await disputes.adminGet(req.params.id) });
});
adminRouter.post("/disputes/:id/messages", validateRequest(s.messageSchema), async (req, res) => {
  res.json({ dispute: await disputes.adminMessage(req.user, req.params.id, req.body.body) });
});
adminRouter.post("/disputes/:id/resolve", validateRequest(s.resolveSchema), async (req, res) => {
  res.json({ dispute: await disputes.adminResolve(req.user, req.params.id, req.body) });
});
adminRouter.get("/reports", async (req, res) => {
  const status = ["OPEN", "REVIEWED", "DISMISSED"].includes(req.query.status) ? req.query.status : undefined;
  res.json({ reports: await reports.listReports({ status }) });
});
adminRouter.post("/reports/:id", validateRequest(s.reportReviewSchema), async (req, res) => {
  res.json({ report: await reports.reviewReport(req.user, req.params.id, req.body) });
});
adminRouter.post("/reviews/:id/hidden", validateRequest(s.hideSchema), async (req, res) => {
  res.json(await reviews.setHidden(req.params.id, req.user, req.body.hidden));
});

module.exports = { buyerRouter, shopRouter, publicRouter, adminRouter };
