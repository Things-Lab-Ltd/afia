const crypto = require("crypto");
const prisma = require("../config/prismaClient");
const AppError = require("./AppError");

// Fixed-window counter kept in Postgres, so every server instance shares it. Keys are hashed with a
// server secret, so stored rows don't reveal IPs or phone numbers.
const SECRET = process.env.RATE_LIMIT_SECRET || process.env.OTP_SECRET;
if (!SECRET) throw new Error("Set RATE_LIMIT_SECRET (or OTP_SECRET)");
const hashKey = (key) => crypto.createHmac("sha256", SECRET).update(key).digest("base64url").slice(0, 32);

// Counts one hit and returns the count in this window. Atomic under concurrency.
const hit = async (key, windowMs) => {
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
  const [row] = await prisma.$queryRaw`
    INSERT INTO "RateLimitBucket" ("key", "windowStart", "count") VALUES (${hashKey(key)}, ${windowStart}, 1)
    ON CONFLICT ("key", "windowStart") DO UPDATE SET "count" = "RateLimitBucket"."count" + 1
    RETURNING "count"`;
  // Now and then, clear out windows from yesterday and before.
  if (Math.random() < 0.01) {
    prisma.rateLimitBucket.deleteMany({ where: { windowStart: { lt: new Date(Date.now() - 86_400_000) } } }).catch(() => {});
  }
  return Number(row.count);
};

// Throws 429 once `key` is used more than `max` times in `windowMs`.
const limit = async (key, max, windowMs, message = "Too many tries. Please wait a little and try again.") => {
  if ((await hit(key, windowMs)) > max) throw new AppError(429, message);
};

module.exports = { limit, hit };
