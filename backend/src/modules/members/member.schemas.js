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

const inviteMemberSchema = z.object({ name, phone, role: role.default("STAFF") });

const updateMemberSchema = z
  .object({ name, role, status: z.enum(["ACTIVE", "SUSPENDED"]) })
  .partial()
  .refine((d) => Object.keys(d).length > 0, "Nothing to change");

module.exports = { inviteMemberSchema, updateMemberSchema };
