const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { OTP } = require("../../config/constants");
const { sendSms, smsAvailable } = require("./sms.service");

const generateCode = () => String(crypto.randomInt(0, 10 ** OTP.length)).padStart(OTP.length, "0");

// Codes are stored as an HMAC so a database leak doesn't expose live codes.
const hashCode = (phone, code) =>
  crypto.createHmac("sha256", process.env.OTP_SECRET).update(`${phone}:${code}`).digest("hex");

const codesMatch = (a, b) => {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

const requestOtp = async (phone) => {
  if (!smsAvailable()) {
    throw new AppError(503, "Phone codes aren't available yet. Use email or Google for now.", undefined, "SMS_OFF");
  }
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const recent = await prisma.otpCode.count({ where: { phone, createdAt: { gte: since } } });
  if (recent >= OTP.maxSendsPerHour) {
    throw new AppError(429, "Too many codes requested. Try again in an hour.");
  }

  const code = generateCode();
  await prisma.otpCode.create({
    data: {
      phone,
      codeHash: hashCode(phone, code),
      expiresAt: new Date(Date.now() + OTP.ttlMinutes * 60 * 1000),
    },
  });

  await sendSms(phone, `Your Afia code is ${code}. It expires in ${OTP.ttlMinutes} minutes.`);
};

// Checks the latest unused code for the phone. Returns true or throws.
const verifyOtp = async (phone, code) => {
  const otp = await prisma.otpCode.findFirst({
    where: { phone, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });

  if (!otp || otp.expiresAt < new Date()) throw new AppError(400, "Code expired. Request a new one.");
  if (otp.attempts >= OTP.maxAttempts) throw new AppError(429, "Too many wrong attempts. Request a new code.");

  if (!codesMatch(otp.codeHash, hashCode(phone, code))) {
    await prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    throw new AppError(400, "Wrong code");
  }

  await prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
  return true;
};

module.exports = { requestOtp, verifyOtp, generateCode, hashCode, codesMatch };
