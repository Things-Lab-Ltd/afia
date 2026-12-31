const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { appUrl } = require("../../utils/appUrl");
const { notify } = require("../notifications/notification.service");
const { qualifyingShops, QUALIFY_SALES, QUALIFY_DAYS } = require("./qualify");

// Seller referrals (item 45): "invite a trader, get a month of Pro free". There's no paid plan yet,
// so rewards are recorded as months owed (rewardMonths) and applied when one exists. A referral
// counts once the new seller's shop is really trading (see qualify.js), not at sign-up.

const CLAIM_DAYS = 14;
const MAX_MONTHS_PER_YEAR = 12;
// No 0/O/1/I: codes are read out loud and typed.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const newCode = () => Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join("");

const codeFor = async (userId) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
  if (user.referralCode) return user.referralCode;
  for (let i = 0; i < 5; i++) {
    try {
      // Only if still unset: two requests at once end up with the same code.
      await prisma.user.updateMany({ where: { id: userId, referralCode: null }, data: { referralCode: newCode() } });
      const { referralCode } = await prisma.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
      if (referralCode) return referralCode;
    } catch (err) {
      // Someone else has that code: try another.
      if (err.code !== "P2002") throw err;
    }
  }
  throw new AppError(503, "Couldn't make your invite code. Try again.");
};

const maskName = (name, phone) => (name ? name.split(" ")[0] : phone ? `…${phone.slice(-4)}` : "A trader");

const myReferrals = async (user) => {
  const code = await codeFor(user.id);
  const rows = await prisma.referral.findMany({
    where: { referrerId: user.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { referredUser: { select: { name: true, phone: true, shops: { select: { name: true }, take: 1 } } } },
  });
  return {
    code,
    link: appUrl(`/join/${code}`),
    rule: { sales: QUALIFY_SALES, days: QUALIFY_DAYS },
    monthsEarned: rows.reduce((n, r) => n + r.rewardMonths, 0),
    referrals: rows.map((r) => ({
      id: r.id,
      who: maskName(r.referredUser.name, r.referredUser.phone),
      shop: r.referredUser.shops[0]?.name ?? null,
      status: r.status,
      rewardMonths: r.rewardMonths,
      createdAt: r.createdAt,
      qualifiedAt: r.qualifiedAt,
    })),
  };
};

// Who a code belongs to, for this user. Refusals carry INVITE_CODE so a form can point at the box.
const referrerFor = async (user, code) => {
  await limit(`referral:claim:${user.id}`, 10, 3_600_000, "Too many tries. Try again later.");
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { createdAt: true, referredBy: { select: { id: true } } } });
  if (me.referredBy) throw new AppError(409, "You've already added who invited you", null, "ALREADY_REFERRED");
  if (me.createdAt < new Date(Date.now() - CLAIM_DAYS * 86_400_000)) throw new AppError(400, `Invite codes are for new accounts (first ${CLAIM_DAYS} days)`, { inviteCode: "Too late" }, "INVITE_CODE");
  const referrer = await prisma.user.findUnique({ where: { referralCode: String(code).toUpperCase() }, select: { id: true } });
  if (!referrer) throw new AppError(404, "That invite code isn't right. Check it with the person who invited you.", { inviteCode: "Not found" }, "INVITE_CODE");
  if (referrer.id === user.id) throw new AppError(400, "You can't use your own invite code", { inviteCode: "Your own" }, "INVITE_CODE");
  return referrer;
};

// A new seller says who invited them. Only for new accounts, once, never yourself.
const claim = async (user, code) => {
  const referrer = await referrerFor(user, code);
  try {
    await prisma.referral.create({ data: { referrerId: referrer.id, referredUserId: user.id } });
  } catch (err) {
    if (err.code === "P2002") throw new AppError(409, "You've already added who invited you");
    throw err;
  }
  return { ok: true };
};

// Worker: pending referrals whose new seller now trades for real.
const runReferrals = async () => {
  const pending = await prisma.referral.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: 500,
    select: { id: true, referrerId: true, referredUser: { select: { name: true, phone: true, shops: { select: { id: true } } } } },
  });
  if (!pending.length) return;
  const ok = await qualifyingShops(prisma, pending.flatMap((r) => r.referredUser.shops.map((s) => s.id)));
  for (const r of pending) {
    if (!r.referredUser.shops.some((s) => ok.has(s.id))) continue;
    await prisma.$transaction(async (tx) => {
      // Lock the referrer's rewards so the yearly cap holds with two servers.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${r.referrerId} FOR UPDATE`;
      const year = await tx.referral.aggregate({ where: { referrerId: r.referrerId, qualifiedAt: { gte: new Date(Date.now() - 365 * 86_400_000) } }, _sum: { rewardMonths: true } });
      const months = (year._sum.rewardMonths ?? 0) < MAX_MONTHS_PER_YEAR ? 1 : 0;
      const { count } = await tx.referral.updateMany({ where: { id: r.id, status: "PENDING" }, data: { status: "QUALIFIED", qualifiedAt: new Date(), rewardMonths: months } });
      if (!count) return;
      await notify(tx, {
        userIds: [r.referrerId],
        type: "referral.qualified",
        title: months ? "You earned a free month of Pro" : "Your invite is trading",
        body: `${maskName(r.referredUser.name, r.referredUser.phone)} is now selling on Afia.${months ? " A free month of Pro is saved for you." : ""}`,
        url: "/dashboard/invite",
      });
    });
  }
};

module.exports = { codeFor, myReferrals, claim, referrerFor, runReferrals, newCode };
