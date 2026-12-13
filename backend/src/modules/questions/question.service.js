const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { notify, shopRecipients } = require("../notifications/notification.service");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_PAGE = 20;
const firstName = (name) => (name || "").trim().split(/\s+/)[0]?.slice(0, 40) || "A buyer";

// Answered questions shown on the product page. Only the asker's first name is public.
const publicQuestions = async (productId) => {
  if (!UUID.test(String(productId))) throw new AppError(404, "Product not found");
  const where = { productId, answeredAt: { not: null }, hiddenAt: null };
  const [questions, total] = await Promise.all([
    prisma.productQuestion.findMany({
      where,
      orderBy: { answeredAt: "desc" },
      take: PUBLIC_PAGE,
      select: { id: true, askerName: true, question: true, answer: true, createdAt: true, answeredAt: true },
    }),
    prisma.productQuestion.count({ where }),
  ]);
  return { questions, total };
};

const ask = async (user, { productId, question }) => {
  await limit(`question:user:${user.id}`, 10, 3_600_000, "You've asked a lot of questions. Try again later.");
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true, name: true, shopId: true, isActive: true, shop: { select: { status: true } } },
  });
  if (!product || !product.isActive || product.shop.status === "SUSPENDED") throw new AppError(404, "Product not found");
  const waiting = await prisma.productQuestion.count({ where: { productId, userId: user.id, answeredAt: null, hiddenAt: null } });
  if (waiting >= 3) throw new AppError(429, "Wait for the shop to answer your other questions on this item");
  return prisma.$transaction(async (tx) => {
    const q = await tx.productQuestion.create({
      data: { shopId: product.shopId, productId, userId: user.id, askerName: firstName(user.name), question },
      select: { id: true, question: true, createdAt: true },
    });
    await notify(tx, {
      userIds: await shopRecipients(tx, product.shopId, "question.answer"),
      shopId: product.shopId,
      // Not "question.*": that prefix is for buyers' alerts.
      type: "qa.asked",
      title: `Question on ${product.name}`,
      body: question,
      url: "/dashboard/questions",
      data: { questionId: q.id },
    });
    return q;
  });
};

// Seller: open (unanswered) or answered questions, newest first.
const listForShop = async (shopId, userId, status) => {
  await getShopAccess(shopId, userId, "question.answer");
  return prisma.productQuestion.findMany({
    where: { shopId, hiddenAt: null, answeredAt: status === "answered" ? { not: null } : null },
    orderBy: status === "answered" ? { answeredAt: "desc" } : { createdAt: "asc" },
    take: 100,
    select: {
      id: true,
      askerName: true,
      question: true,
      answer: true,
      createdAt: true,
      answeredAt: true,
      product: { select: { id: true, name: true, images: { orderBy: { position: "asc" }, take: 1, select: { url: true } } } },
    },
  });
};

const findInShop = async (shopId, questionId) => {
  const q = UUID.test(String(questionId))
    ? await prisma.productQuestion.findFirst({ where: { id: questionId, shopId }, include: { product: { select: { name: true } } } })
    : null;
  if (!q) throw new AppError(404, "Question not found");
  return q;
};

// Answers (or corrects an answer). The asker is told the first time.
const answer = async (shopId, questionId, user, text) => {
  await getShopAccess(shopId, user.id, "question.answer");
  const q = await findInShop(shopId, questionId);
  if (q.hiddenAt) throw new AppError(400, "This question was hidden");
  return prisma.$transaction(async (tx) => {
    const updated = await tx.productQuestion.update({
      where: { id: q.id },
      data: { answer: text, answeredAt: q.answeredAt ?? new Date(), answeredById: user.id },
      select: { id: true, question: true, answer: true, answeredAt: true },
    });
    if (!q.answeredAt) {
      await notify(tx, {
        userIds: [q.userId],
        type: "question.answered",
        title: `${q.product.name}: the shop answered`,
        body: text,
        url: `/p/${q.productId}`,
      });
    }
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "question.answered",
      entityType: "productQuestion",
      entityId: q.id,
      summary: `Answered a question on ${q.product.name}`,
    });
    return updated;
  });
};

const hide = async (shopId, questionId, user) => {
  await getShopAccess(shopId, user.id, "question.answer");
  const q = await findInShop(shopId, questionId);
  await prisma.productQuestion.update({ where: { id: q.id }, data: { hiddenAt: new Date() } });
  await logActivity(null, { shopId, actor: user, action: "question.hidden", entityType: "productQuestion", entityId: q.id, summary: `Hid a question on ${q.product.name}` });
  return null;
};

module.exports = { publicQuestions, ask, listForShop, answer, hide };
