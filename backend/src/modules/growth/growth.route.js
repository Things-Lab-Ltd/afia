const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const { requireAuth, requireAdmin, requirePersonalDevice } = require("../../middleware/auth.middleware");
const { phoneField } = require("../auth/auth.schemas");
const { createShopSchema } = require("../shops/shop.schemas");
const { MAX_PRICE_KOBO } = require("../products/product.schemas");
const referrals = require("./referral.service");
const agents = require("./agent.service");

// /api/me/referral (signed in, own phone)
const referralRouter = express.Router();
referralRouter.use(requireAuth, requirePersonalDevice);
referralRouter.get("/", async (req, res) => res.json(await referrals.myReferrals(req.user)));
referralRouter.post("/claim", validateRequest(z.object({ code: z.string().trim().regex(/^[A-Za-z0-9]{6}$/, "Invite codes are 6 letters and numbers") })), async (req, res) =>
  res.json(await referrals.claim(req.user, req.body.code))
);

// /api/agent (signed-in field agent, own phone)
const agentRouter = express.Router();
agentRouter.use(requireAuth, requirePersonalDevice);
agentRouter.get("/me", async (req, res) => res.json(await agents.me(req.user)));
agentRouter.post("/onboard/code", validateRequest(z.object({ ownerPhone: phoneField })), async (req, res) => res.json(await agents.startOnboarding(req.user, req.body)));
agentRouter.post(
  "/onboard",
  validateRequest(z.object({ ownerPhone: phoneField, code: z.string().regex(/^\d{4,8}$/, "Enter the code from the trader's phone"), ownerName: z.string().trim().min(2).max(80), shop: createShopSchema })),
  async (req, res) => res.status(201).json(await agents.onboard(req.user, req.body))
);

// /api/admin/agents (Afia team)
const adminRouter = express.Router();
adminRouter.use(requireAuth, requireAdmin);
const agentSchema = z.object({
  phone: phoneField,
  name: z.string().trim().max(80).optional(),
  commissionKobo: z.number().int().min(0).max(MAX_PRICE_KOBO),
  area: z.string().trim().max(80).optional(),
  active: z.boolean().optional(),
});
adminRouter.get("/", async (req, res) => res.json({ agents: await agents.adminList() }));
adminRouter.put("/", validateRequest(agentSchema), async (req, res) => res.json({ agents: await agents.adminSave(req.user, req.body) }));
adminRouter.get("/coverage", async (req, res) => res.json({ areas: await agents.adminCoverage() }));
adminRouter.get("/:userId", async (req, res) => res.json(await agents.adminGet(req.params.userId)));
adminRouter.post("/:userId/pay", async (req, res) => res.json(await agents.adminPay(req.user, req.params.userId)));

module.exports = { referralRouter, agentRouter, adminRouter };
