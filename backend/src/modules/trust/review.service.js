const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { notify, shopRecipients } = require("../notifications/notification.service");
const { ownsOrder } = require("../buyers/ownership");

// Reviews only from real purchases: a paid sale whose customer phone is the buyer's own (verified
// at sign-in), within REVIEW_DAYS of paying. One per sale; the buyer can change it in that time.
const REVIEW_DAYS = 60;
const DAY_MS = 86_400_000;
const PAGE = 20;

const publicView = (r) => ({
  id: r.id,
  rating: r.rating,
  body: r.body,
  reply: r.reply,
  repliedAt: r.repliedAt,
  createdAt: r.createdAt,
  // First name and initial only.
  author: (() => {
    const [first, last] = String(r.user?.name ?? "Buyer").trim().split(/\s+/);
    return last ? `${first} ${last[0]}.` : first;
  })(),
});

const eligibleInvoice = async (db, user, token) => {
  const invoice = await db.invoice.findUnique({
    where: { publicToken: String(token) },
    select: { id: true, shopId: true, status: true, paidAt: true, customerPhone: true, shop: { select: { name: true } } },
  });
  if (!ownsOrder(invoice, user)) throw new AppError(404, "Order not found");
  if (invoice.status !== "PAID" || !invoice.paidAt) throw new AppError(400, "You can review once the order is paid");
  if (invoice.paidAt < new Date(Date.now() - REVIEW_DAYS * DAY_MS)) throw new AppError(400, `Reviews are for purchases in the last ${REVIEW_DAYS} days`);
  return invoice;
};

const writeReview = async (user, { token, rating, body }) => {
  await limit(`review:${user.id}`, 20, DAY_MS, "Too many reviews today. Try again tomorrow.");
  return prisma.$transaction(async (tx) => {
    const invoice = await eligibleInvoice(tx, user, token);
    // Locks the shop's rating totals while they change.
    await tx.$queryRaw`SELECT id FROM "Shop" WHERE id = ${invoice.shopId} FOR UPDATE`;
    const before = await tx.review.findUnique({ where: { invoiceId: invoice.id } });
    const text = body?.trim() || null;
    let review;
    if (before) {
      review = await tx.review.update({ where: { id: before.id }, data: { rating, body: text } });
      if (!before.hiddenAt) await tx.shop.update({ where: { id: invoice.shopId }, data: { ratingSum: { increment: rating - before.rating } } });
    } else {
      review = await tx.review.create({ data: { shopId: invoice.shopId, invoiceId: invoice.id, userId: user.id, rating, body: text } });
      await tx.shop.update({ where: { id: invoice.shopId }, data: { ratingCount: { increment: 1 }, ratingSum: { increment: rating } } });
      await notify(tx, {
        userIds: await shopRecipients(tx, invoice.shopId, "review.reply"),
        shopId: invoice.shopId,
        type: "review.new",
        title: `${"★".repeat(rating)}${"☆".repeat(5 - rating)} from ${user.name ?? "a buyer"}`,
        body: text ? text.slice(0, 140) : "No comment",
        url: "/dashboard/reviews",
      });
    }
    return { id: review.id, rating: review.rating, body: review.body, reply: review.reply, createdAt: review.createdAt };
  });
};

// The buyer's own review of an order (to show or edit it).
const myReview = async (user, token) => {
  const invoice = await prisma.invoice.findUnique({ where: { publicToken: String(token) }, select: { customerPhone: true, review: true } });
  if (!ownsOrder(invoice, user)) throw new AppError(404, "Order not found");
  return invoice.review ? { rating: invoice.review.rating, body: invoice.review.body, reply: invoice.review.reply } : null;
};

const reviewPage = async (where, cursor) => {
  const rows = await prisma.review.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE + 1,
    ...(cursor && { cursor: { id: String(cursor) }, skip: 1 }),
    include: { user: { select: { name: true } } },
  });
  const more = rows.length > PAGE;
  const page = more ? rows.slice(0, PAGE) : rows;
  return { page, nextCursor: more ? page[page.length - 1].id : null };
};

const publicReviews = async (slug, cursor) => {
  const shop = await prisma.shop.findUnique({ where: { slug: String(slug) }, select: { id: true, status: true, ratingCount: true, ratingSum: true } });
  if (!shop || shop.status === "SUSPENDED") throw new AppError(404, "Shop not found");
  const { page, nextCursor } = await reviewPage({ shopId: shop.id, hiddenAt: null }, cursor);
  return {
    rating: shop.ratingCount ? { average: Math.round((shop.ratingSum / shop.ratingCount) * 10) / 10, count: shop.ratingCount } : null,
    reviews: page.map(publicView),
    nextCursor,
  };
};

const shopReviews = async (shopId, userId, cursor) => {
  await getShopAccess(shopId, userId, "shop.view");
  const { page, nextCursor } = await reviewPage({ shopId }, cursor);
  return { reviews: page.map((r) => ({ ...publicView(r), hidden: Boolean(r.hiddenAt) })), nextCursor };
};

const replyToReview = async (shopId, reviewId, user, { reply }) => {
  await getShopAccess(shopId, user.id, "review.reply");
  const review = await prisma.review.findFirst({ where: { id: reviewId, shopId } });
  if (!review) throw new AppError(404, "Review not found");
  const text = reply.trim() || null;
  const updated = await prisma.review.update({ where: { id: review.id }, data: { reply: text, repliedAt: text ? new Date() : null }, include: { user: { select: { name: true } } } });
  await logActivity(null, { shopId, actor: user, action: "review.reply", entityType: "review", entityId: review.id, summary: text ? `Replied to a ${review.rating}-star review` : "Removed a review reply" });
  return publicView(updated);
};

// Afia hides abusive reviews; hidden ones stop counting.
const setHidden = async (reviewId, admin, hidden) =>
  prisma.$transaction(async (tx) => {
    const review = await tx.review.findUnique({ where: { id: reviewId } });
    if (!review) throw new AppError(404, "Review not found");
    if (Boolean(review.hiddenAt) === hidden) return { hidden };
    await tx.$queryRaw`SELECT id FROM "Shop" WHERE id = ${review.shopId} FOR UPDATE`;
    await tx.review.update({ where: { id: review.id }, data: { hiddenAt: hidden ? new Date() : null } });
    const sign = hidden ? -1 : 1;
    await tx.shop.update({ where: { id: review.shopId }, data: { ratingCount: { increment: sign }, ratingSum: { increment: sign * review.rating } } });
    await logActivity(tx, { shopId: review.shopId, actor: admin, action: "admin.review", entityType: "review", entityId: review.id, summary: `Afia ${hidden ? "hid" : "restored"} a ${review.rating}-star review` });
    return { hidden };
  });

module.exports = { REVIEW_DAYS, writeReview, myReview, publicReviews, shopReviews, replyToReview, setHidden };
