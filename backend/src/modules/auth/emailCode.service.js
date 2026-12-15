const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { OTP } = require("../../config/constants");
const { generateCode, codesMatch } = require("./otp.service");
const { mailAvailable, sendMail } = require("./mail.service");

// Codes sent by email: same rules as SMS codes (6 digits, 5 minutes, 5 tries, 5 sends an hour).
// The purpose is part of the hash, so a login code can't be used to reset a password.
const hashEmailCode = (email, purpose, code) => crypto.createHmac("sha256", process.env.OTP_SECRET).update(`email:${purpose}:${email}:${code}`).digest("hex");

const MESSAGES = {
  LOGIN: { subject: "Your Afia login code", line: "Use this code to log in to Afia" },
  VERIFY: { subject: "Confirm your email for Afia", line: "Use this code to confirm your email on Afia" },
  RESET_PASSWORD: { subject: "Reset your Afia password", line: "Use this code to set a new Afia password" },
  SIGNUP: { subject: "Confirm your email for Afia", line: "Use this code to confirm your email and open your Afia account" },
};

const requireMail = () => {
  if (!mailAvailable()) throw new AppError(503, "Email isn't available yet. Log in with your phone number or Google instead.", undefined, "MAIL_OFF");
};

// pending (SIGNUP only): { passwordHash, name } of the account to make once the code is entered.
const requestEmailCode = async (email, purpose, pending) => {
  requireMail();
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const recent = await prisma.emailCode.count({ where: { email, createdAt: { gte: since } } });
  if (recent >= OTP.maxSendsPerHour) throw new AppError(429, "Too many codes requested. Try again in an hour.");

  const code = generateCode();
  await prisma.emailCode.create({
    data: {
      email,
      purpose,
      codeHash: hashEmailCode(email, purpose, code),
      expiresAt: new Date(Date.now() + OTP.ttlMinutes * 60 * 1000),
      ...(pending && { pendingPasswordHash: pending.passwordHash, pendingName: pending.name ?? null }),
    },
  });
  const { subject, line } = MESSAGES[purpose];
  await sendMail({ to: email, subject, text: `${line}: ${code}\n\nIt expires in ${OTP.ttlMinutes} minutes. If you didn't ask for it, you can ignore this email.` });
};

// Checks the latest unused code for this email and purpose, and uses it up. Throws if wrong.
// Returns the code's row (a SIGNUP row carries the pending account).
const verifyEmailCode = async (email, purpose, code) => {
  requireMail();
  const row = await prisma.emailCode.findFirst({ where: { email, purpose, consumedAt: null }, orderBy: { createdAt: "desc" } });
  if (!row || row.expiresAt < new Date()) throw new AppError(400, "That code has expired. Ask for a new one.");
  if (row.attempts >= OTP.maxAttempts) throw new AppError(429, "Too many wrong tries. Ask for a new code.");
  if (!codesMatch(row.codeHash, hashEmailCode(email, purpose, code))) {
    await prisma.emailCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
    throw new AppError(400, "That code isn't right. Check the email and try again.");
  }
  // Used once, even if two requests race: only one update matches consumedAt = null.
  const { count } = await prisma.emailCode.updateMany({ where: { id: row.id, consumedAt: null }, data: { consumedAt: new Date() } });
  if (!count) throw new AppError(400, "That code was already used. Ask for a new one.");
  return row;
};

module.exports = { requestEmailCode, verifyEmailCode, hashEmailCode };
