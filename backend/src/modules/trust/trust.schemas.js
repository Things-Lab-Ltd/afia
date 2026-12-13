const { z } = require("zod");
const { normalizeNigerianPhone } = require("../../utils/phone");

const token = z.string().trim().min(16).max(64).regex(/^[A-Za-z0-9_-]+$/);
const text = (max) => z.string().trim().min(1, "Write something").max(max);

const reviewSchema = z.object({ token, rating: z.number().int().min(1).max(5), body: z.string().trim().max(1000).optional() });
const replySchema = z.object({ reply: z.string().trim().max(1000) });
const hideSchema = z.object({ hidden: z.boolean() });

const disputeSchema = z.object({
  token,
  reason: z.enum(["NOT_RECEIVED", "NOT_AS_DESCRIBED", "DAMAGED", "WRONG_ITEM", "OTHER"]),
  message: text(2000),
});
const messageSchema = z.object({ body: text(2000) });
const resolveSchema = z
  .object({
    outcome: z.enum(["REFUND", "PARTIAL_REFUND", "REPLACEMENT", "REJECTED"]),
    refundKobo: z.number().int().min(100).max(1_000_000_000_00).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((d) => (d.outcome === "PARTIAL_REFUND") === (d.refundKobo != null), { message: "Enter an amount for a part refund only", path: ["refundKobo"] });

const reportSchema = z.object({
  slug: z.string().trim().min(1).max(80),
  reason: z.enum(["SCAM", "FAKE_PRODUCTS", "NOT_DELIVERED", "ABUSIVE", "PROHIBITED_ITEMS", "OTHER"]),
  details: z.string().trim().max(1000).optional(),
});
const reportReviewSchema = z.object({ status: z.enum(["REVIEWED", "DISMISSED"]), note: z.string().trim().max(500).optional() });

const phone = z.string().transform((v, ctx) => {
  const n = normalizeNigerianPhone(v);
  if (!n) ctx.addIssue({ code: "custom", message: "Enter the rider's phone number, like 0803 123 4567" });
  return n ?? z.NEVER;
});
const riderSchema = z.object({ riderName: z.string().trim().min(2).max(60), riderPhone: phone });
const riderStatusSchema = z.object({ status: z.enum(["PICKED_UP", "DELIVERED"]) });

module.exports = { reviewSchema, replySchema, hideSchema, disputeSchema, messageSchema, resolveSchema, reportSchema, reportReviewSchema, riderSchema, riderStatusSchema };
