const { Prisma } = require("@prisma/client");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { ENUGU_CENTER } = require("../../config/constants");
const { escapeLike } = require("../discovery/discovery.service");
const { getShopAccess } = require("../access/access.service");
const { notify, shopRecipients } = require("../notifications/notification.service");

// "Ask the market" (item 44). A buyer asks "who has X?"; up to 30 matching shops near them are
// told (nearest first) and can answer with a price and a product. Only those shops see the request.
// The buyer's phone is never shown to shops: they reply in Afia and the buyer contacts them.

const RADIUS_M = 10_000;
const MAX_SHOPS = 30;
const OPEN_DAYS = 3;
const MAX_OPEN = 3;
const ANSWER_PERM = "question.answer";
const MIN_TEXT_SCORE = 0.5;

// Shops with an active product matching the text (or in the category), physical ones within 10 km,
// plus online shops. The asker's own shops are left out.
const matchShops = async ({ text, categoryId, lat, lng }, userId) => {
  const like = `%${escapeLike(text)}%`;
  const point = Prisma.sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;
  const category = categoryId ? Prisma.sql`OR p."categoryId" = ${categoryId}` : Prisma.empty;
  const rows = await prisma.$queryRaw`
    SELECT s.id, MIN(CASE WHEN s.type = 'PHYSICAL' THEN ST_Distance(s.location, ${point}) END) AS distance
    FROM "Product" p JOIN "Shop" s ON s.id = p."shopId"
    WHERE p."isActive" AND s.status <> 'SUSPENDED' AND s."ownerId" <> ${userId}
      AND (s.type = 'ONLINE' OR ST_DWithin(s.location, ${point}, ${RADIUS_M}))
      AND (p.name ILIKE ${like} OR afia_text_score(${text}, p.name) >= ${MIN_TEXT_SCORE}
           OR to_tsvector('english', p.name || ' ' || coalesce(p.description, '')) @@ plainto_tsquery('english', ${text}) ${category})
    GROUP BY s.id
    ORDER BY distance ASC NULLS LAST
    LIMIT ${MAX_SHOPS}`;
  return rows.map((r) => r.id);
};

const createRequest = async (user, input) => {
  await limit(`market:user:${user.id}`, 5, 86_400_000, "You can ask up to 5 times a day");
  const open = await prisma.marketRequest.count({ where: { userId: user.id, status: "OPEN", expiresAt: { gt: new Date() } } });
  if (open >= MAX_OPEN) throw new AppError(429, `You have ${MAX_OPEN} open requests. Close one to ask again.`);
  if (input.categoryId && !(await prisma.category.findUnique({ where: { id: input.categoryId }, select: { id: true } }))) throw new AppError(400, "Category not found");
  const where = input.latitude != null ? { lat: input.latitude, lng: input.longitude } : ENUGU_CENTER;
  const shopIds = await matchShops({ text: input.text, categoryId: input.categoryId, ...where }, user.id);

  return prisma.$transaction(async (tx) => {
    const request = await tx.marketRequest.create({
      data: {
        userId: user.id,
        text: input.text,
        categoryId: input.categoryId ?? null,
        area: input.area ?? null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        maxPriceKobo: input.maxPriceKobo ?? null,
        notified: shopIds.length,
        expiresAt: new Date(Date.now() + OPEN_DAYS * 86_400_000),
      },
    });
    if (shopIds.length) {
      await tx.marketRequestShop.createMany({ data: shopIds.map((shopId) => ({ requestId: request.id, shopId })) });
      for (const shopId of shopIds) {
        await notify(tx, {
          userIds: await shopRecipients(tx, shopId, ANSWER_PERM),
          shopId,
          type: "shop.marketRequest",
          title: "A buyer is looking for something",
          body: `"${input.text.slice(0, 80)}"${input.area ? ` in ${input.area}` : ""}. Do you have it?`,
          url: `/dashboard/market/${request.id}`,
          data: { requestId: request.id },
        });
      }
    }
    return { id: request.id, notified: shopIds.length };
  });
};

const responseView = (r) => ({
  id: r.id,
  message: r.message,
  priceKobo: r.priceKobo,
  createdAt: r.createdAt,
  shop: { id: r.shop.id, name: r.shop.name, slug: r.shop.slug, area: r.shop.area, phone: r.shop.phone, whatsapp: r.shop.whatsapp, verified: r.shop.kycStatus === "VERIFIED" },
  product: r.product && { id: r.product.id, name: r.product.name, image: r.product.images[0]?.url ?? null },
});
const responseInclude = {
  shop: { select: { id: true, name: true, slug: true, area: true, phone: true, whatsapp: true, kycStatus: true } },
  product: { select: { id: true, name: true, images: { orderBy: { position: "asc" }, take: 1, select: { url: true } } } },
};
const requestView = (r) => ({
  id: r.id,
  text: r.text,
  area: r.area,
  maxPriceKobo: r.maxPriceKobo,
  status: r.status === "OPEN" && r.expiresAt <= new Date() ? "CLOSED" : r.status,
  notified: r.notified,
  expiresAt: r.expiresAt,
  createdAt: r.createdAt,
  responses: (r.responses ?? []).map(responseView),
});

const myRequests = async (user) => {
  const rows = await prisma.marketRequest.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 30,
    include: { responses: { orderBy: { createdAt: "asc" }, include: responseInclude } },
  });
  return rows.map(requestView);
};

const getMine = async (user, id) => {
  const r = await prisma.marketRequest.findFirst({ where: { id, userId: user.id }, include: { responses: { orderBy: { createdAt: "asc" }, include: responseInclude } } });
  if (!r) throw new AppError(404, "Request not found");
  return requestView(r);
};

const closeMine = async (user, id) => {
  const { count } = await prisma.marketRequest.updateMany({ where: { id, userId: user.id }, data: { status: "CLOSED" } });
  if (!count) throw new AppError(404, "Request not found");
  return { ok: true };
};

// Shop side: only requests this shop was told about.
const shopRequests = async (shopId, userId) => {
  await getShopAccess(shopId, userId, ANSWER_PERM);
  const links = await prisma.marketRequestShop.findMany({ where: { shopId }, orderBy: { createdAt: "desc" }, take: 50, select: { requestId: true } });
  const rows = await prisma.marketRequest.findMany({
    where: { id: { in: links.map((l) => l.requestId) } },
    orderBy: { createdAt: "desc" },
    include: { responses: { where: { shopId }, include: responseInclude } },
  });
  return rows.map((r) => ({ ...requestView(r), answered: r.responses.length > 0 }));
};

const shopRequest = async (shopId, userId, requestId) => {
  await getShopAccess(shopId, userId, ANSWER_PERM);
  const link = await prisma.marketRequestShop.findUnique({ where: { requestId_shopId: { requestId, shopId } } });
  if (!link) throw new AppError(404, "Request not found");
  const r = await prisma.marketRequest.findUnique({ where: { id: requestId }, include: { responses: { where: { shopId }, include: responseInclude } } });
  return { ...requestView(r), answered: r.responses.length > 0 };
};

const respond = async (shopId, user, requestId, input) => {
  await getShopAccess(shopId, user.id, ANSWER_PERM);
  const link = await prisma.marketRequestShop.findUnique({ where: { requestId_shopId: { requestId, shopId } } });
  if (!link) throw new AppError(404, "Request not found");
  if (input.productId && !(await prisma.product.findFirst({ where: { id: input.productId, shopId, isActive: true }, select: { id: true } }))) {
    throw new AppError(400, "That product isn't on sale in this shop");
  }
  return prisma.$transaction(async (tx) => {
    const [request] = await tx.$queryRaw`SELECT id, "userId", status::text, "expiresAt", text FROM "MarketRequest" WHERE id = ${requestId} FOR UPDATE`;
    if (request.status !== "OPEN" || request.expiresAt <= new Date()) throw new AppError(409, "The buyer has closed this request");
    let response;
    try {
      response = await tx.marketResponse.create({
        data: { requestId, shopId, productId: input.productId ?? null, priceKobo: input.priceKobo ?? null, message: input.message },
        include: responseInclude,
      });
    } catch (err) {
      if (err.code === "P2002") throw new AppError(409, "Your shop already answered this request");
      throw err;
    }
    await notify(tx, {
      userIds: [request.userId],
      type: "market.reply",
      title: `${response.shop.name} has it`,
      body: `For "${request.text.slice(0, 60)}": ${input.message.slice(0, 100)}`,
      url: `/account/market/${requestId}`,
      data: { requestId },
    });
    return responseView(response);
  });
};

module.exports = { createRequest, myRequests, getMine, closeMine, shopRequests, shopRequest, respond, matchShops };
