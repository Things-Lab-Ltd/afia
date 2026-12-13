const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const service = require("./expense.service");
const { profitSchema, getProfit } = require("./profit.service");

// Mounted at /api/shops/:shopId (auth applied by the shop router).
const router = express.Router({ mergeParams: true });

router.get("/expenses", validateRequest(service.listExpensesSchema, "query"), async (req, res) => {
  res.json(await service.listExpenses(req.params.shopId, req.user.id, req.validatedQuery));
});
router.post("/expenses", validateRequest(service.createExpenseSchema), async (req, res) => {
  res.status(201).json({ expense: await service.createExpense(req.params.shopId, req.user, req.body) });
});
router.delete("/expenses/:expenseId", async (req, res) => {
  await service.deleteExpense(req.params.shopId, req.params.expenseId, req.user);
  res.status(204).end();
});
router.get("/reports/profit", validateRequest(profitSchema, "query"), async (req, res) => {
  res.json(await getProfit(req.params.shopId, req.user.id, req.validatedQuery));
});

module.exports = router;
