const { z } = require("zod");

const payoutSchema = z.object({
  bankCode: z.string().trim().min(2).max(10).regex(/^[0-9A-Za-z-]+$/),
  accountNumber: z.string().trim().regex(/^\d{10}$/, "Enter the 10-digit account number"),
});

// CAC registrations: RC = company, BN = business name, IT = incorporated trustees.
const COMPANY_TYPES = ["COMPANY", "BUSINESS_NAME", "INCORPORATED_TRUSTEES"];

const kycSchema = z
  .object({
    kind: z.enum(["BVN", "NIN", "CAC"]),
    number: z.string().trim().toUpperCase().overwrite((s) => s.replace(/[\s-]/g, "")).max(20),
    companyType: z.enum(COMPANY_TYPES).optional(),
    // The owner agreed, on this screen, to the number being checked against official records (NDPA 2023).
    consent: z.literal(true, { error: "Tick the box to agree to the check first" }),
  })
  .refine((d) => (d.kind === "CAC" ? /^(RC|BN|IT)?\d{4,9}$/.test(d.number) : /^\d{11}$/.test(d.number)), {
    message: "Check the number. BVN and NIN are 11 digits; CAC is like RC123456 or BN1234567.",
    path: ["number"],
  })
  .refine((d) => d.kind !== "CAC" || d.companyType, { message: "Choose the type of registration", path: ["companyType"] });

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
// The owner's BVN for the shop's account number (passed to the payment partner, never stored).
const accountNumberSchema = z.preprocess((v) => v ?? {}, z.object({
  bvn: z
    .string()
    .trim()
    .overwrite((v) => v.replace(/[\s-]/g, ""))
    .regex(/^\d{11}$/, "A BVN is 11 digits")
    .optional(),
}));
const adminKycSchema = z.object({ status: z.enum(["VERIFIED", "FAILED"]), reason: z.string().trim().max(300).optional() });

module.exports = { COMPANY_TYPES, payoutSchema, kycSchema, optionsSchema, payOrderSchema, testResultSchema, adminKycSchema, matchSchema, accountNumberSchema };
