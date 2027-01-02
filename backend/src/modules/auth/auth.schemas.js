const { z } = require("zod");
const { normalizeNigerianPhone } = require("../../utils/phone");

const phoneField = z
  .string({ error: "Phone number is required" })
  .transform((value, ctx) => {
    const phone = normalizeNigerianPhone(value);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: "Enter a valid Nigerian mobile number" });
      return z.NEVER;
    }
    return phone;
  });

const requestOtpSchema = z.object({ phone: phoneField });

const verifyOtpSchema = z.object({
  phone: phoneField,
  code: z.string().regex(/^\d{6}$/, "Code must be 6 digits"),
});

// Stored trimmed and lower-case (the database checks it), so "Ada@Mail.com " and "ada@mail.com" are one account.
const emailField = z
  .string({ error: "Enter your email address" })
  .trim()
  .toLowerCase()
  .max(254, "That email address is too long")
  .pipe(z.email({ error: "Enter a valid email address, like ada@gmail.com" }));

// Strength is checked in password.js (with a clear message); here only the type and a hard cap.
const passwordField = z.string({ error: "Enter a password" }).min(1, "Enter a password").max(128, "Use at most 128 characters for your password");
const codeField = z.string().trim().regex(/^\d{6}$/, "The code is 6 digits");
const nameField = z.string().trim().min(2, "Your name is too short").max(80);

const signupSchema = z.object({ email: emailField, password: passwordField, name: nameField.optional() });
const passwordLoginSchema = z.object({ email: emailField, password: passwordField });
const emailOnlySchema = z.object({ email: emailField });
const emailCodeLoginSchema = z.object({ email: emailField, code: codeField });
const resetPasswordSchema = z.object({ email: emailField, code: codeField, password: passwordField });
const googleSchema = z.object({ credential: z.string().min(20).max(4096) });
const addEmailLoginSchema = z.object({ email: emailField, password: passwordField });
const changeEmailSchema = z.object({ email: emailField, currentPassword: z.string().max(128).optional() });
const changePasswordSchema = z.object({ currentPassword: z.string().max(128), password: passwordField });
const codeOnlySchema = z.object({ code: codeField });
const phoneOnlySchema = z.object({ phone: phoneField });
const addPhoneSchema = z.object({ phone: phoneField, code: codeField });

// contactPhone: typed in, no code (SMS codes can't be sent yet). Empty clears it.
const updateMeSchema = z
  .object({
    name: z
      .string()
      .transform((v) => v.replace(/\s+/g, " ").trim())
      .pipe(z.string().min(2, "Enter your name, at least 2 letters").max(80, "Keep your name under 80 letters").regex(/\p{L}/u, "Enter your name in letters")),
    contactPhone: z.preprocess((v) => (typeof v === "string" && !v.trim() ? null : v), phoneField.nullable()),
  })
  .partial()
  .refine((d) => Object.keys(d).length > 0, "Nothing to change");

module.exports = {
  phoneField,
  emailField,
  requestOtpSchema,
  verifyOtpSchema,
  updateMeSchema,
  signupSchema,
  passwordLoginSchema,
  emailOnlySchema,
  emailCodeLoginSchema,
  resetPasswordSchema,
  googleSchema,
  addEmailLoginSchema,
  changeEmailSchema,
  changePasswordSchema,
  codeOnlySchema,
  phoneOnlySchema,
  addPhoneSchema,
};
