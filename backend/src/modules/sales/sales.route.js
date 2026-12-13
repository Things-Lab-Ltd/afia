const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const { createInvoiceSchema, payInvoiceSchema, paymentSchema, listInvoicesSchema } = require("./invoice.schemas");
const controller = require("./sales.controller");

// Owner routes, mounted at /api/shops/:shopId (auth applied by the shop router).
const router = express.Router({ mergeParams: true });

router.get("/summary", controller.summary);
// Counts for the menu badges (orders waiting, approvals, transfers to confirm, questions, …).
router.get("/attention", async (req, res) => res.json(await require("../shops/attention.service").attention(req.params.shopId, req.user.id)));
router.get("/staff-board", controller.staffBoard);
router.get("/customers", controller.customers);
router.get("/invoices", validateRequest(listInvoicesSchema, "query"), controller.list);
router.post("/invoices", validateRequest(createInvoiceSchema), controller.create);
router.get("/invoices/:invoiceId", controller.get);
router.post("/invoices/:invoiceId/pay", validateRequest(payInvoiceSchema), controller.pay);
router.post("/invoices/:invoiceId/cancel", controller.cancel);
router.post("/invoices/:invoiceId/confirm-transfer", controller.confirmTransfer);
router.post("/invoices/:invoiceId/payments", validateRequest(paymentSchema), controller.addPayment);
router.get("/debtors", controller.listDebtors);
router.get("/debtors/:customerId", controller.getDebtor);
router.post("/debtors/:customerId/reminded", controller.markReminded);

// Public, mounted at /api/public/documents. The token is the only key, so it must stay unguessable.
const publicRouter = express.Router();
publicRouter.get("/:token", controller.publicDocument);
publicRouter.get("/:token/pdf", controller.publicDocumentPdf);

module.exports = { router, publicRouter };
