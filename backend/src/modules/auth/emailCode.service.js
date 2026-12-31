const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { OTP } = require("../../config/constants");
const { generateCode, codesMatch } = require("./otp.service");
const { mailAvailable, sendMail } = require("./mail.service");
const { renderEmail } = require("../../services/emailTemplate");

// Codes sent by email: same rules as SMS codes (6 digits, 5 minutes, 5 tries, 5 sends an hour).
// The purpose is part of the hash, so a login code can't be used to reset a password.
const hashEmailCode = (email, purpose, code) => crypto.createHmac("sha256", process.env.OTP_SECRET).update(`email:${purpose}:${email}:${code}`).digest("hex");

const MESSAGES = {
  LOGIN: {
    subject: "Your Afia login code",
    line: "Use this code to log in to Afia",
    heading: "Here's your login code",
    intro: "Enter this code on Afia to log in.",
  },
  VERIFY: {
    subject: "Confirm your email for Afia",
    line: "Use this code to confirm your email on Afia",
    heading: "Confirm your email",
    intro: "Enter this code on Afia to confirm this is your email.",
  },
  RESET_PASSWORD: {
    subject: "Reset your Afia password",
    line: "Use this code to set a new Afia password",
    heading: "Reset your password",
    intro: "Enter this code on Afia, then choose your new password.",
  },
  SIGNUP: {
    subject: "Confirm your email for Afia",
    line: "Use this code to confirm your email and open your Afia account",
    heading: "Welcome to Afia!",
    intro: "You're one step away. Enter this code to confirm your email and open your account.",
  },
};

const codeEmail = (purpose, code) => {
  const m = MESSAGES[purpose];
  const expiry = `It expires in ${OTP.ttlMinutes} minutes, and works once.`;
  const ignore = "If you didn't ask for it, you can ignore this email: nothing changes without the code. Never share it with anyone, including people who say they're from Afia.";
  return renderEmail({
    preheader: `Your code is ${code}. ${expiry}`,
    heading: m.heading,
    paragraphs: [m.intro],
    code,
    after: [expiry, ignore],
    reason: "You got this email because someone entered this address on Afia.",
    text: `${m.line}: ${code}\n\n${expiry} If you didn't ask for it, you can ignore this email.`,
  });
};

const requireMail = () => {
  if (!mailAvailable()) throw new AppError(503, "Email isn't available right now. Try again in a little while, or log in with Google.", undefined, "MAIL_OFF");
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
  await sendMail({ to: email, subject: MESSAGES[purpose].subject, ...codeEmail(purpose, code) });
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

module.exports = { requestEmailCode, verifyEmailCode, hashEmailCode, codeEmail };
