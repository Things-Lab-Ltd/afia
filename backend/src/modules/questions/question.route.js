const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const { requireAuth, requirePersonalDevice } = require("../../middleware/auth.middleware");
const service = require("./question.service");

const askSchema = z.object({ productId: z.uuid(), question: z.string().trim().min(3, "Type your question").max(500) }).strict();
const answerSchema = z.object({ answer: z.string().trim().min(1, "Type your answer").max(1000) }).strict();

// /api/public/products/:productId/questions
const publicRouter = express.Router();
publicRouter.get("/:productId/questions", async (req, res) => {
  res.set("Cache-Control", "public, max-age=30");
  res.json(await service.publicQuestions(req.params.productId));
});

// /api/me/questions (a signed-in buyer, on their own phone)
const buyerRouter = express.Router();
buyerRouter.post("/", requireAuth, requirePersonalDevice, validateRequest(askSchema), async (req, res) => {
  res.status(201).json({ question: await service.ask(req.user, req.body) });
});

// /api/shops/:shopId/questions (signed in, question.answer)
const shopRouter = express.Router();
shopRouter.get("/:shopId/questions", async (req, res) => {
  res.json({ questions: await service.listForShop(req.params.shopId, req.user.id, req.query.status === "answered" ? "answered" : "open") });
});
shopRouter.post("/:shopId/questions/:questionId/answer", validateRequest(answerSchema), async (req, res) => {
  res.json({ question: await service.answer(req.params.shopId, req.params.questionId, req.user, req.body.answer) });
});
shopRouter.post("/:shopId/questions/:questionId/hide", async (req, res) => {
  await service.hide(req.params.shopId, req.params.questionId, req.user);
  res.status(204).end();
});

module.exports = { publicRouter, buyerRouter, shopRouter };
