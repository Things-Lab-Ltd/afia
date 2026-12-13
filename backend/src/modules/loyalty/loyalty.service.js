const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { watDate, WAT_OFFSET_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { notify, shopRecipients } = require("../notifications/notification.service");

// Loyalty (item 42): a stamp card. Every paid purchase of at least loyaltyMinKobo since the card
// started (or since the last reward) is a stamp; with loyaltyEvery stamps, the next purchase gets
// loyaltyRewardBps off. The sale that used a reward doesn't count as a stamp. Cancelling it gives the
// reward back.

const enabled = (shop) => Boolean(shop.loyaltyEvery && shop.loyaltyRewardBps && shop.loyaltyStartedAt);

const stampsFor = async (db, shop, customerId) => {
  if (!enabled(shop)) return { stamps: 0, ready: false };
  const last = await db.loyaltyRedemption.findFirst({ where: { customerId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const since = last && last.createdAt > shop.loyaltyStartedAt ? last.createdAt : shop.loyaltyStartedAt;
  const stamps = await db.invoice.count({
    where: { shopId: shop.id, customerId, status: "PAID", paidAt: { gte: since }, totalKobo: { gte: shop.loyaltyMinKobo }, loyaltyRedemption: null },
  });
  return { stamps: Math.min(stamps, shop.loyaltyEvery), ready: stamps >= shop.loyaltyEvery };
};

const rewardKobo = (shop, subtotalKobo) => Math.floor((subtotalKobo * shop.loyaltyRewardBps) / 10_000);

// Before the sale: the reward, if the customer has earned it. Not locked; useReward checks again.
const quoteReward = async (shop, customerId, subtotalKobo) => {
  if (!enabled(shop)) throw new AppError(400, "Loyalty rewards are off for this shop");
  if (!customerId) throw new AppError(400, "Choose the customer to use their reward");
  const { ready } = await stampsFor(prisma, shop, customerId);
  if (!ready) throw new AppError(400, "This customer hasn't earned a reward yet");
  return rewardKobo(shop, subtotalKobo);
};

// In the sale's transaction: lock the customer so two tills can't use one reward twice.
const useRewardInTx = async (tx, shop, customerId, invoiceId, discountKobo, userId) => {
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId} FOR UPDATE`;
  const { ready } = await stampsFor(tx, shop, customerId);
  if (!ready) throw new AppError(409, "This customer's reward was just used");
  await tx.loyaltyRedemption.create({ data: { shopId: shop.id, customerId, invoiceId, discountKobo, createdById: userId } });
};

// A cancelled sale gives its reward back.
const returnRewardInTx = (tx, invoiceId) => tx.loyaltyRedemption.deleteMany({ where: { invoiceId } });

const settingsView = (shop) => ({
  enabled: enabled(shop),
  every: shop.loyaltyEvery,
  rewardBps: shop.loyaltyRewardBps,
  minKobo: Number(shop.loyaltyMinKobo),
  startedAt: shop.loyaltyStartedAt,
  birthdayMessage: shop.birthdayMessage,
});

const getSettings = async (shopId, userId) => {
  const { shop } = await getShopAccess(shopId, userId, "customer.view");
  return settingsView(shop);
};

const saveSettings = async (shopId, user, input) => {
  const { shop } = await getShopAccess(shopId, user.id, "shop.edit");
  const on = input.every != null;
  const updated = await prisma.shop.update({
    where: { id: shopId },
    data: {
      loyaltyEvery: on ? input.every : null,
      loyaltyRewardBps: on ? input.rewardBps : null,
      loyaltyMinKobo: input.minKobo ?? 0,
      // Stamps count from when the card starts, so turning it on never surprises with old sales.
      loyaltyStartedAt: on ? (shop.loyaltyStartedAt ?? new Date()) : null,
      birthdayMessage: input.birthdayMessage || null,
    },
  });
  await logActivity(null, {
    shopId,
    actor: user,
    action: "loyalty.settings",
    entityType: "shop",
    entityId: shopId,
    summary: on ? `Loyalty: ${input.rewardBps / 100}% off after every ${input.every} purchases${input.minKobo ? ` of ${naira(input.minKobo)} or more` : ""}` : "Loyalty turned off",
  });
  return settingsView(updated);
};

const customerCard = async (shopId, userId, customerId) => {
  const { shop } = await getShopAccess(shopId, userId, "customer.view");
  const customer = await prisma.customer.findFirst({ where: { id: customerId, shopId }, select: { id: true, name: true, phone: true, birthMonth: true, birthDay: true } });
  if (!customer) throw new AppError(404, "Customer not found");
  const { stamps, ready } = await stampsFor(prisma, shop, customerId);
  const rewards = await prisma.loyaltyRedemption.count({ where: { customerId } });
  return { customer, loyalty: { ...settingsView(shop), stamps, ready, rewardsUsed: rewards } };
};

const setBirthday = async (shopId, user, customerId, { birthMonth, birthDay }) => {
  await getShopAccess(shopId, user.id, "customer.view");
  const { count } = await prisma.customer.updateMany({ where: { id: customerId, shopId }, data: { birthMonth: birthMonth ?? null, birthDay: birthDay ?? null } });
  if (!count) throw new AppError(404, "Customer not found");
  return customerCard(shopId, user.id, customerId);
};

const watMonthDay = (when) => {
  const d = new Date(when.getTime() + WAT_OFFSET_MS);
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};

const DEFAULT_BIRTHDAY = "Happy birthday {name}! 🎉 From all of us at {shop}, have a lovely day.";
const birthdayText = (shop, name) => (shop.birthdayMessage || DEFAULT_BIRTHDAY).replace(/\{name\}/g, name.split(" ")[0]).replace(/\{shop\}/g, shop.name);

// Birthdays today and in the next 6 days (29 Feb birthdays show on 28 Feb in other years).
const upcomingBirthdays = async (shopId, userId, now = new Date()) => {
  const { shop } = await getShopAccess(shopId, userId, "customer.view");
  const days = Array.from({ length: 7 }, (_, i) => watMonthDay(new Date(now.getTime() + i * 86_400_000)));
  const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const year = new Date(now.getTime() + WAT_OFFSET_MS).getUTCFullYear();
  if (!leap(year) && days.some((d) => d.month === 2 && d.day === 28)) days.push({ month: 2, day: 29, alias: true });
  const customers = await prisma.customer.findMany({
    where: { shopId, OR: days.map((d) => ({ birthMonth: d.month, birthDay: d.day })) },
    select: { id: true, name: true, phone: true, birthMonth: true, birthDay: true },
    take: 200,
  });
  const order = (c) => {
    const i = days.findIndex((d) => d.month === c.birthMonth && d.day === c.birthDay);
    return days[i]?.alias ? days.findIndex((d) => d.month === 2 && d.day === 28) : i;
  };
  return customers
    .map((c) => ({ ...c, inDays: order(c), message: birthdayText(shop, c.name) }))
    .sort((a, b) => a.inDays - b.inDays || a.name.localeCompare(b.name));
};

// Worker: at 9am Enugu time, tell owners and managers whose customers have a birthday today.
const runBirthdays = async (now = new Date()) => {
  if (new Date(now.getTime() + WAT_OFFSET_MS).getUTCHours() !== 9) return;
  const { month, day } = watMonthDay(now);
  const periodStart = new Date(`${watDate(now)}T00:00:00Z`);
  const rows = await prisma.$queryRaw`
    SELECT c."shopId", s."ownerId", count(*)::int AS n FROM "Customer" c JOIN "Shop" s ON s.id = c."shopId" AND s.status <> 'SUSPENDED'
    WHERE c."birthMonth" = ${month} AND c."birthDay" = ${day}
      AND NOT EXISTS (SELECT 1 FROM "DigestRun" d WHERE d."userId" = s."ownerId" AND d."shopId" = c."shopId" AND d.kind = 'birthdays' AND d."periodStart" = ${periodStart})
    GROUP BY c."shopId", s."ownerId" LIMIT 2000`;
  for (const r of rows) {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.$executeRaw`
        INSERT INTO "DigestRun" ("userId", "shopId", kind, "periodStart") VALUES (${r.ownerId}, ${r.shopId}, 'birthdays', ${periodStart}) ON CONFLICT DO NOTHING`;
      if (!claimed) return;
      await notify(tx, {
        userIds: await shopRecipients(tx, r.shopId, "customer.view"),
        shopId: r.shopId,
        type: "customer.birthday",
        title: r.n === 1 ? "A customer's birthday is today" : `${r.n} customers' birthdays today`,
        body: "Send a quick birthday message on WhatsApp. It's ready to go.",
        url: "/dashboard/customers?tab=birthdays",
        data: { count: r.n },
      });
    });
  }
};

module.exports = { enabled, stampsFor, quoteReward, useRewardInTx, returnRewardInTx, getSettings, saveSettings, customerCard, setBirthday, upcomingBirthdays, runBirthdays, birthdayText };
