const { z } = require("zod");
const { normalizeNigerianPhone } = require("../../utils/phone");

const phone = z.string().transform((value, ctx) => {
  const normalized = normalizeNigerianPhone(value);
  if (!normalized) {
    ctx.addIssue({ code: "custom", message: "Enter a valid Nigerian mobile number" });
    return z.NEVER;
  }
  return normalized;
});

const name = z.string().trim().min(2, "Enter their name").max(60);
const role = z.enum(["MANAGER", "STAFF"]);

// Stored trimmed and lower-case, like account emails, so the invite matches the account they log in with.
const email = z
  .string({ error: "Enter their email address" })
  .trim()
  .toLowerCase()
  .max(254, "That email address is too long")
  .pipe(z.email({ error: "Enter a valid email address, like chidi@gmail.com" }));

// Staff log in with this email. The phone is optional: only to send them the invite on WhatsApp.
const inviteMemberSchema = z.object({
  name,
  email,
  phone: z.preprocess((v) => (typeof v === "string" && !v.trim() ? undefined : v), phone.optional()),
  role: role.default("STAFF"),
});

const updateMemberSchema = z
  .object({ name, role, status: z.enum(["ACTIVE", "SUSPENDED"]) })
  .partial()
  .refine((d) => Object.keys(d).length > 0, "Nothing to change");

module.exports = { inviteMemberSchema, updateMemberSchema };
