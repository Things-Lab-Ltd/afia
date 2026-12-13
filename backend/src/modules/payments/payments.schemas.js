const { z } = require("zod");

const payoutSchema = z.object({
  bankCode: z.string().trim().min(2).max(10).regex(/^[0-9A-Za-z-]+$/),
  accountNumber: z.string().trim().regex(/^\d{10}$/, "Enter the 10-digit account number"),
});

const kycSchema = z
  .object({
    kind: z.enum(["BVN", "NIN", "CAC"]),
    number: z.string().trim().toUpperCase().max(20),
  })
  .refine((d) => (d.kind === "CAC" ? /^(RC|BN|IT)?\d{4,9}$/.test(d.number) : /^\d{11}$/.test(d.number)), {
    message: "Check the number. BVN and NIN are 11 digits; CAC is like RC123456.",
    path: ["number"],
  });

const optionsSchema = z
  .object({
    cardPayments: z.boolean().optional(),
    layaway: z.boolean().optional(),
    layawayDays: z.number().int().min(7).max(90).optional(),
    layawayMinBps: z.number().int().min(1000).max(9000).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "Nothing to change" });

const payOrderSchema = z.object({ amountKobo: z.number().int().min(100).max(1_000_000_000_00).optional() });
const testResultSchema = z.object({ success: z.boolean() });
const matchSchema = z.object({ invoiceId: z.uuid() });
const adminKycSchema = z.object({ status: z.enum(["VERIFIED", "FAILED"]), reason: z.string().trim().max(300).optional() });

module.exports = { payoutSchema, kycSchema, optionsSchema, payOrderSchema, testResultSchema, adminKycSchema, matchSchema };
