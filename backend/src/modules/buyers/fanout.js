const prisma = require("../../config/prismaClient");
const { notify } = require("../notifications/notification.service");

// Messages to a shop's followers. Queued in the request's transaction; the notification worker
// sends them in batches, so a shop with many followers never makes a request slow.

const BATCH = 500;
// Followers hear from a shop at most once a day, however many sales it starts.
const QUIET_MS = 24 * 60 * 60 * 1000;

// When the shop's followers can next be told something, or null when that's now.
const nextFollowerMessageAt = async (db, shopId) => {
  const recent = await db.fanout.findFirst({ where: { shopId, createdAt: { gt: new Date(Date.now() - QUIET_MS) } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  return recent ? new Date(recent.createdAt.getTime() + QUIET_MS) : null;
};

const queueForFollowers = async (tx, { shopId, type, title, body, url = null }) => {
  if (await nextFollowerMessageAt(tx, shopId)) return null;
  return tx.fanout.create({ data: { shopId, type, title: title.slice(0, 120), body: body.slice(0, 300), url } });
};

// Sends one batch of the oldest unfinished message. Returns how many people it reached (0 = nothing to do).
// SKIP LOCKED lets several API servers run this at once without sending twice.
const runFanoutOnce = () =>
  prisma.$transaction(async (tx) => {
    const [job] = await tx.$queryRaw`
      SELECT "id", "shopId", "type", "title", "body", "url", "cursorUserId" FROM "Fanout"
      WHERE "doneAt" IS NULL ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!job) return 0;
    const shop = await tx.shop.findUnique({ where: { id: job.shopId }, select: { status: true } });
    const followers =
      shop && shop.status !== "SUSPENDED"
        ? await tx.savedShop.findMany({
            where: { shopId: job.shopId, follow: true, ...(job.cursorUserId && { userId: { gt: job.cursorUserId } }) },
            orderBy: { userId: "asc" },
            take: BATCH,
            select: { userId: true },
          })
        : [];
    const userIds = followers.map((f) => f.userId);
    // Buyer notifications aren't tied to a shop the person works in, so no shopId.
    await notify(tx, { userIds, type: job.type, title: job.title, body: job.body, url: job.url });
    await tx.fanout.update({
      where: { id: job.id },
      data: userIds.length === BATCH ? { cursorUserId: userIds[userIds.length - 1] } : { cursorUserId: userIds.at(-1) ?? job.cursorUserId, doneAt: new Date() },
    });
    return Math.max(userIds.length, 1);
  }, { timeout: 30_000 });

module.exports = { queueForFollowers, nextFollowerMessageAt, runFanoutOnce, BATCH };
