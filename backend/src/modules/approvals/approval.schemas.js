const { z } = require("zod");
const { createInvoiceSchema, stockSchema } = require("../sales/invoice.schemas");

const reason = z.string().trim().min(3, "Say why, so the owner can decide").max(300);

// What staff can ask an owner or manager to allow.
const createApprovalSchema = z.discriminatedUnion("type", [
  // A sale over the discount limit or under a minimum price. `sale` is the normal new-sale body.
  z.object({ type: z.literal("SALE"), sale: createInvoiceSchema, note: z.string().trim().max(300).optional() }),
  z.object({ type: z.literal("CANCEL_SALE"), invoiceId: z.uuid(), note: reason }),
  z.object({ type: z.literal("STOCK_CHANGE"), productId: z.uuid(), stock: stockSchema, note: reason }),
]);

const decideSchema = z.object({
  note: z.string().trim().max(300).optional(),
});

const rejectSchema = z.object({
  note: z.string().trim().min(3, "Tell them why").max(300),
});

const listApprovalsSchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"]).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

module.exports = { createApprovalSchema, decideSchema, rejectSchema, listApprovalsSchema, saleSchema: createInvoiceSchema, stockSchema };
