const express = require("express");
const { z } = require("zod");
const validateRequest = require("../../middleware/validateRequest");
const { requireAuth, requirePersonalDevice } = require("../../middleware/auth.middleware");
const service = require("./notification.service");
const push = require("./push.service");

const listSchema = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  unread: z
    .enum(["1", "0", "true", "false"])
    .optional()
    .transform((v) => v === "1" || v === "true"),
  // "buyer": only alerts from shops you follow, items you watch and questions you asked.
  scope: z.enum(["buyer"]).optional(),
});

const readSchema = z
  .object({ ids: z.array(z.uuid()).min(1).max(100).optional(), all: z.literal(true).optional() })
  .refine((b) => b.ids || b.all, "Send ids or all: true");

// Push services use https endpoints; anything else is refused so the server never calls
// arbitrary internal addresses.
const subscriptionSchema = z.object({
  endpoint: z
    .url()
    .max(1000)
    .refine((u) => u.startsWith("https://"), "Push endpoint must use https"),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

// Mounted at /api/notifications.
const router = express.Router();
router.use(requireAuth);

router.get("/", validateRequest(listSchema, "query"), async (req, res) => {
  res.json(await service.listNotifications(req.user.id, req.validatedQuery));
});
router.get("/unread-count", async (req, res) => {
  res.json({ unread: await service.unreadCount(req.user.id) });
});
router.post("/read", validateRequest(readSchema), async (req, res) => {
  res.json(await service.markRead(req.user.id, req.body));
});

// Phone and browser push.
router.get("/push/key", (req, res) => {
  res.json({ publicKey: push.publicKey() });
});
router.post("/push/subscriptions", requirePersonalDevice, validateRequest(subscriptionSchema), async (req, res) => {
  if (!push.enabled()) return res.status(503).json({ message: "Push notifications aren't set up on this server" });
  await push.subscribe(req.user.id, req.body, String(req.get("user-agent") ?? "").slice(0, 300));
  res.status(201).json({ ok: true });
});
router.delete("/push/subscriptions", validateRequest(subscriptionSchema.pick({ endpoint: true })), async (req, res) => {
  await push.unsubscribe(req.user.id, req.body.endpoint);
  res.status(204).end();
});

module.exports = router;
