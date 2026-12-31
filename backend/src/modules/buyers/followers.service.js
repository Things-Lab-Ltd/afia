const prisma = require("../../config/prismaClient");
const { getShopAccess } = require("../access/access.service");
const { notify, shopRecipients } = require("../notifications/notification.service");
const { nextFollowerMessageAt } = require("./fanout");

// What a shop knows about its followers: numbers only, never who they are. A follower is someone
// following now who isn't one of the shop's own people; ShopFollowLog remembers when each first
// followed, so stopping and starting again never counts (or is announced) as someone new.

const DAY_MS = 86_400_000;
// A store page shows its count only from here: "0 followers" helps nobody.
const PUBLIC_FROM = 10;

// Called in the transaction that saves the follow.
const logFollow = async (tx, shopId, userId) => {
  const shop = await tx.shop.findUnique({
    where: { id: shopId },
    select: { ownerId: true, members: { where: { userId, status: "ACTIVE" }, select: { id: true }, take: 1 } },
  });
  if (!shop || shop.ownerId === userId || shop.members.length) return;
  await tx.shopFollowLog.createMany({ data: [{ shopId, userId }], skipDuplicates: true });
};

const counts = async (db, shopId) => {
  const [row] = await db.$queryRaw`
    SELECT count(*)::int AS total, (count(*) FILTER (WHERE l."firstAt" > ${new Date(Date.now() - 7 * DAY_MS)}))::int AS "newThisWeek"
    FROM "ShopFollowLog" l JOIN "SavedShop" s ON s."shopId" = l."shopId" AND s."userId" = l."userId" AND s.follow
    WHERE l."shopId" = ${shopId}`;
  return row;
};

const publicFollowers = async (shopId) => {
  const { total } = await counts(prisma, shopId);
  return total >= PUBLIC_FROM ? total : null;
};

const shopFollowers = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "promo.manage");
  const [c, nextMessageAt] = await Promise.all([counts(prisma, shopId), nextFollowerMessageAt(prisma, shopId)]);
  return { ...c, nextMessageAt };
};

const people = (n) => `${n} new follower${n === 1 ? "" : "s"}`;

// Tells a shop about followers it hasn't heard of: at once for the first, then at most once a day.
// In the app only (no email, no phone push). The shop row is locked so two servers never both tell it.
const tellShop = (shopId) =>
  prisma.$transaction(async (tx) => {
    const [shop] = await tx.$queryRaw`SELECT id FROM "Shop" WHERE id = ${shopId} AND status <> 'SUSPENDED' FOR NO KEY UPDATE SKIP LOCKED`;
    if (!shop) return 0;
    const last = await tx.shopFollowLog.findFirst({ where: { shopId, toldAt: { not: null } }, orderBy: { toldAt: "desc" }, select: { toldAt: true } });
    if (last && last.toldAt > new Date(Date.now() - DAY_MS)) return 0;
    const n = await tx.$executeRaw`
      UPDATE "ShopFollowLog" l SET "toldAt" = ${new Date()}
      WHERE l."shopId" = ${shopId} AND l."toldAt" IS NULL
        AND EXISTS (SELECT 1 FROM "SavedShop" s WHERE s."shopId" = l."shopId" AND s."userId" = l."userId" AND s.follow)`;
    if (!n) return 0;
    const { total } = await counts(tx, shopId);
    await notify(tx, {
      userIds: await shopRecipients(tx, shopId, "promo.manage"),
      shopId,
      // Not "follow.": those are a buyer's own alerts.
      type: "shop.followers",
      title: !last && n === 1 ? "Your shop has its first follower" : people(n),
      body: `You have ${total} follower${total === 1 ? "" : "s"} now. Start a flash sale and they'll hear about it.`,
      url: "/dashboard/promotions?tab=flash",
      push: false,
    });
    return n;
  });

// Worker: shops whose day of quiet is over and that have followers they weren't told about.
const runFollowerNews = async () => {
  const shops = await prisma.$queryRaw`
    SELECT DISTINCT l."shopId" FROM "ShopFollowLog" l
    JOIN "SavedShop" s ON s."shopId" = l."shopId" AND s."userId" = l."userId" AND s.follow
    WHERE l."toldAt" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "ShopFollowLog" x WHERE x."shopId" = l."shopId" AND x."toldAt" > ${new Date(Date.now() - DAY_MS)})
    LIMIT 200`;
  for (const { shopId } of shops) await tellShop(shopId);
};

module.exports = { logFollow, publicFollowers, shopFollowers, tellShop, runFollowerNews, PUBLIC_FROM };
