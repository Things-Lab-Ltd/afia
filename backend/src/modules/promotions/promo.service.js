const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { DAY_MS } = require("../../utils/time");
const { limit } = require("../../utils/rateLimit");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { notify, shopRecipients } = require("../notifications/notification.service");
const { buildLines } = require("../sales/invoice.service");
const { queueForFollowers, runFanoutOnce } = require("../buyers/fanout");

const OFFER_VALID_MS = 2 * DAY_MS;
const pct = (bps) => `${bps / 100}%`;
const watTime = (d) => d.toLocaleString("en-NG", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });

// ---------- Discount codes ----------

// Why a code can't be used on this subtotal, or null if it can.
const codeProblem = (code, subtotalKobo, now = new Date()) => {
  if (!code || !code.isActive) return "That code isn't valid";
  if (code.startsAt && code.startsAt > now) return "That code isn't active yet";
  if (code.endsAt && code.endsAt <= now) return "That code has expired";
  if (code.maxUses != null && code.usedCount >= code.maxUses) return "That code has been used up";
  if (subtotalKobo != null && subtotalKobo < Number(code.minSubtotalKobo)) return `That code needs an order of at least ${naira(code.minSubtotalKobo)}`;
  return null;
};

const codeAmount = (code, subtotalKobo) =>
  code.kind === "PERCENT" ? Math.floor((subtotalKobo * code.percentBps) / 10_000) : Math.min(Number(code.amountKobo), subtotalKobo);

const listCodes = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "promo.manage");
  return prisma.discountCode.findMany({ where: { shopId }, orderBy: { createdAt: "desc" }, take: 200 });
};

const createCode = async (shopId, user, data) => {
  await getShopAccess(shopId, user.id, "promo.manage");
  try {
    return await prisma.$transaction(async (tx) => {
      const code = await tx.discountCode.create({ data: { shopId, ...data } });
      await logActivity(tx, {
        shopId,
        actor: user,
        action: "promo.code",
        entityType: "discountCode",
        entityId: code.id,
        summary: `Discount code ${code.code}: ${code.kind === "PERCENT" ? pct(code.percentBps) : naira(code.amountKobo)} off`,
      });
      return code;
    });
  } catch (err) {
    if (err.code === "P2002") throw new AppError(409, "You already have a code with that name");
    throw err;
  }
};

const updateCode = async (shopId, codeId, user, data) => {
  await getShopAccess(shopId, user.id, "promo.manage");
  const code = await prisma.discountCode.findFirst({ where: { id: codeId, shopId } });
  if (!code) throw new AppError(404, "Code not found");
  if (data.maxUses != null && data.maxUses < code.usedCount) throw new AppError(400, `It has already been used ${code.usedCount} times`);
  return prisma.discountCode.update({ where: { id: code.id }, data });
};

// A used code is switched off rather than deleted, so old orders still say which code they used.
const removeCode = async (shopId, codeId, user) => {
  await getShopAccess(shopId, user.id, "promo.manage");
  const code = await prisma.discountCode.findFirst({ where: { id: codeId, shopId } });
  if (!code) throw new AppError(404, "Code not found");
  if (code.usedCount > 0) return prisma.discountCode.update({ where: { id: code.id }, data: { isActive: false } });
  await prisma.discountCode.delete({ where: { id: code.id } });
  return null;
};

// For the cart: does this code work? Limited per network so codes can't be guessed.
const checkCodePublic = async (slug, code, ip) => {
  await limit(`code:ip:${ip}`, 30, 3_600_000, "Too many tries. Try again later.");
  const shop = await prisma.shop.findUnique({ where: { slug: String(slug) }, select: { id: true, status: true } });
  if (!shop || shop.status === "SUSPENDED") throw new AppError(404, "Shop not found");
  const found = await prisma.discountCode.findUnique({ where: { shopId_code: { shopId: shop.id, code: String(code).trim().toUpperCase() } } });
  const problem = codeProblem(found, null);
  if (problem) throw new AppError(404, problem);
  return { code: found.code, kind: found.kind, percentBps: found.percentBps, amountKobo: found.amountKobo, minSubtotalKobo: found.minSubtotalKobo };
};

// Inside the order's transaction: counts one use, unless it ran out a moment ago.
const useCodeInTx = async (tx, codeId) => {
  const rows = await tx.$queryRaw`
    UPDATE "DiscountCode" SET "usedCount" = "usedCount" + 1
    WHERE "id" = ${codeId} AND "isActive" AND ("maxUses" IS NULL OR "usedCount" < "maxUses")
    RETURNING "id"`;
  if (!rows.length) throw new AppError(409, "That code was just used up. Remove it and try again.");
};

// ---------- Flash sales ----------

const listFlashSales = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "promo.manage");
  return prisma.flashSale.findMany({
    where: { shopId, endsAt: { gt: new Date(Date.now() - 30 * DAY_MS) } },
    orderBy: { startsAt: "desc" },
    include: { items: { select: { product: { select: { id: true, name: true } } } } },
  });
};

const createFlashSale = async (shopId, user, { productIds, ...data }) => {
  await getShopAccess(shopId, user.id, "promo.manage");
  if (data.endsAt <= new Date()) throw new AppError(400, "That sale would already be over");
  const ids = [...new Set(productIds)];
  const owned = await prisma.product.count({ where: { shopId, id: { in: ids } } });
  if (owned !== ids.length) throw new AppError(400, "One of the products isn't in this shop");
  const created = await prisma.$transaction(async (tx) => {
    const sale = await tx.flashSale.create({ data: { shopId, ...data, items: { create: ids.map((productId) => ({ productId })) } } });
    // Followers hear about sales that are on now (a scheduled sale is announced when queued too,
    // with its start time, so nobody misses it).
    const shop = await tx.shop.findUnique({ where: { id: shopId }, select: { name: true, slug: true } });
    const startsLater = sale.startsAt > new Date();
    await queueForFollowers(tx, {
      shopId,
      type: "follow.flash",
      title: `${shop.name}: ${pct(sale.percentBps)} off`,
      body: `${sale.name}${startsLater ? `, from ${watTime(sale.startsAt)}` : ""} until ${watTime(sale.endsAt)}`,
      url: `/s/${shop.slug}`,
    });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "promo.flash",
      entityType: "flashSale",
      entityId: sale.id,
      summary: `Flash sale "${sale.name}": ${pct(sale.percentBps)} off ${ids.length} product${ids.length === 1 ? "" : "s"}`,
    });
    return sale;
  });
  // The first batch goes out now, so followers hear at once; the worker sends any that are left.
  await runFanoutOnce().catch((err) => console.error("follower messages:", err.message));
  return created;
};

// Not started: removed. Running: ends now. Past sales stay, as orders were priced by them.
const endFlashSale = async (shopId, saleId, user) => {
  await getShopAccess(shopId, user.id, "promo.manage");
  const sale = await prisma.flashSale.findFirst({ where: { id: saleId, shopId } });
  if (!sale) throw new AppError(404, "Flash sale not found");
  const now = new Date();
  if (sale.startsAt > now) await prisma.flashSale.delete({ where: { id: sale.id } });
  else if (sale.endsAt > now) await prisma.flashSale.update({ where: { id: sale.id }, data: { endsAt: now } });
  await logActivity(null, { shopId, actor: user, action: "promo.flash", entityType: "flashSale", entityId: sale.id, summary: `Flash sale "${sale.name}" ended` });
  return null;
};

// ---------- Bundles ----------

const bundleInclude = {
  items: {
    select: {
      productId: true,
      variantId: true,
      quantity: true,
      product: { select: { name: true, isActive: true, images: { orderBy: { position: "asc" }, take: 1, select: { url: true } }, variants: { select: { id: true, name: true } } } },
    },
  },
};

const listBundles = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "promo.manage");
  return prisma.bundle.findMany({ where: { shopId }, orderBy: { createdAt: "desc" }, include: bundleInclude });
};

const createBundle = async (shopId, user, { items, ...data }) => {
  await getShopAccess(shopId, user.id, "promo.manage");
  // Prices the items normally: checks they're this shop's, sellable, and that options are picked.
  const lines = await buildLines(shopId, items);
  const normal = lines.reduce((s, l) => s + l.lineTotalKobo, 0);
  if (data.priceKobo >= normal) throw new AppError(400, `The bundle price should be less than the items bought separately (${naira(normal)})`);
  return prisma.$transaction(async (tx) => {
    const bundle = await tx.bundle.create({ data: { shopId, ...data, items: { create: items } }, include: bundleInclude });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "promo.bundle",
      entityType: "bundle",
      entityId: bundle.id,
      summary: `Bundle "${bundle.name}" for ${naira(bundle.priceKobo)} (separately ${naira(normal)})`,
    });
    return bundle;
  });
};

const setBundleActive = async (shopId, bundleId, user, isActive) => {
  await getShopAccess(shopId, user.id, "promo.manage");
  const { count } = await prisma.bundle.updateMany({ where: { id: bundleId, shopId }, data: { isActive } });
  if (!count) throw new AppError(404, "Bundle not found");
  return prisma.bundle.findUnique({ where: { id: bundleId }, include: bundleInclude });
};

// Storefront: bundles whose items are all still on sale, with the separate price for comparison.
const publicBundles = async (shopId) => {
  const bundles = await prisma.bundle.findMany({ where: { shopId, isActive: true }, orderBy: { createdAt: "desc" }, take: 12, include: bundleInclude });
  const out = [];
  for (const b of bundles) {
    if (!b.items.every((i) => i.product.isActive)) continue;
    try {
      const lines = await buildLines(shopId, b.items.map(({ productId, variantId, quantity }) => ({ productId, variantId: variantId ?? undefined, quantity })));
      const separateKobo = lines.reduce((s, l) => s + l.lineTotalKobo, 0);
      if (Number(b.priceKobo) >= separateKobo) continue;
      out.push({
        id: b.id,
        name: b.name,
        description: b.description,
        priceKobo: b.priceKobo,
        separateKobo,
        items: b.items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          quantity: i.quantity,
          name: i.variantId ? `${i.product.name} (${i.product.variants.find((v) => v.id === i.variantId)?.name ?? ""})` : i.product.name,
          image: i.product.images[0]?.url ?? null,
        })),
      });
    } catch {
      // An option was removed or a price is now "call for price": leave the bundle off the store.
    }
  }
  return out;
};

// ---------- Offers ----------

const publicOffer = (o) => ({
  status: o.status === "ACCEPTED" && o.expiresAt && o.expiresAt <= new Date() ? "EXPIRED" : o.status,
  amountKobo: o.amountKobo,
  quantity: o.quantity,
  variantId: o.variantId,
  expiresAt: o.expiresAt,
  token: o.token,
  product: { id: o.product.id, name: o.product.name, image: o.product.images[0]?.url ?? null },
  shop: { name: o.shop.name, slug: o.shop.slug, subdomain: o.shop.subdomain, whatsapp: o.shop.whatsapp },
});
const offerInclude = {
  product: { select: { id: true, name: true, images: { orderBy: { position: "asc" }, take: 1, select: { url: true } } } },
  shop: { select: { name: true, slug: true, subdomain: true, whatsapp: true } },
};

const makeOffer = async (productId, body, ip) => {
  await limit(`offer:ip:${ip}`, 10, 3_600_000, "Too many offers from this network. Try again later.");
  const product = await prisma.product.findUnique({
    where: { id: String(productId) },
    select: { id: true, name: true, shopId: true, isActive: true, negotiable: true, quantity: true, shop: { select: { status: true } }, variants: { select: { id: true, name: true, isActive: true, quantity: true } } },
  });
  if (!product || !product.isActive || product.shop.status === "SUSPENDED") throw new AppError(404, "Product not found");
  if (!product.negotiable) throw new AppError(400, "This seller doesn't take offers on this item");
  const active = product.variants.filter((v) => v.isActive);
  const variant = body.variantId ? active.find((v) => v.id === body.variantId) : null;
  if (body.variantId && !variant) throw new AppError(400, "That option isn't available");
  if (!variant && active.length) throw new AppError(400, "Choose which one (size, colour…) first");
  const pending = await prisma.offer.count({ where: { productId: product.id, buyerPhone: body.buyer.phone, status: "PENDING" } });
  if (pending >= 2) throw new AppError(429, "You already have offers waiting on this item");

  return prisma.$transaction(async (tx) => {
    const offer = await tx.offer.create({
      data: {
        shopId: product.shopId,
        productId: product.id,
        variantId: variant?.id ?? null,
        quantity: body.quantity,
        amountKobo: body.amountKobo,
        buyerName: body.buyer.name,
        buyerPhone: body.buyer.phone,
        message: body.message || null,
        token: crypto.randomBytes(16).toString("hex"),
      },
      include: offerInclude,
    });
    const item = variant ? `${product.name} (${variant.name})` : product.name;
    await notify(tx, {
      userIds: await shopRecipients(tx, product.shopId, "promo.manage"),
      shopId: product.shopId,
      type: "offer.made",
      title: `Offer from ${body.buyer.name}`,
      body: `${naira(body.amountKobo)} each for ${body.quantity} × ${item}`,
      url: "/dashboard/promotions?tab=offers",
      data: { offerId: offer.id },
    });
    return publicOffer(offer);
  });
};

const getOfferPublic = async (token) => {
  const offer = await prisma.offer.findUnique({ where: { token: String(token) }, include: offerInclude });
  if (!offer) throw new AppError(404, "Offer not found");
  return publicOffer(offer);
};

const listOffers = async (shopId, userId, status) => {
  await getShopAccess(shopId, userId, "promo.manage");
  return prisma.offer.findMany({
    where: { shopId, ...(status && { status }) },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { product: { select: { id: true, name: true, priceKobo: true, images: { orderBy: { position: "asc" }, take: 1, select: { url: true } } } } },
  });
};

// Accept (optionally at a counter price) or decline. Accepted offers can be used once for 48 hours.
const decideOffer = async (shopId, offerId, user, { accept, counterKobo }) => {
  await getShopAccess(shopId, user.id, "promo.manage");
  const offer = await prisma.offer.findFirst({ where: { id: offerId, shopId }, include: { product: { select: { name: true } } } });
  if (!offer) throw new AppError(404, "Offer not found");
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.offer.updateMany({
      where: { id: offer.id, status: "PENDING" },
      data: accept
        ? { status: "ACCEPTED", amountKobo: counterKobo ?? offer.amountKobo, expiresAt: new Date(Date.now() + OFFER_VALID_MS), decidedAt: new Date(), decidedById: user.id }
        : { status: "DECLINED", decidedAt: new Date(), decidedById: user.id },
    });
    if (!count) throw new AppError(409, "This offer was already answered");
    const price = naira(counterKobo ?? offer.amountKobo);
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "promo.offer",
      entityType: "offer",
      entityId: offer.id,
      summary: accept
        ? `${counterKobo ? "Countered" : "Accepted"} ${offer.buyerName}'s offer on ${offer.product.name}: ${price} each`
        : `Declined ${offer.buyerName}'s offer on ${offer.product.name}`,
    });
    return tx.offer.findUnique({ where: { id: offer.id } });
  });
};

// Inside an order's transaction: an accepted, unexpired offer for exactly this item, used once.
const useOfferInTx = async (tx, shopId, token, item) => {
  const offer = await tx.offer.findUnique({ where: { token: String(token) } });
  const now = new Date();
  if (!offer || offer.shopId !== shopId || offer.status !== "ACCEPTED" || !offer.expiresAt || offer.expiresAt <= now) {
    throw new AppError(400, "That offer can't be used. It may have expired or been used already.");
  }
  if (offer.productId !== item.productId || (offer.variantId ?? null) !== (item.variantId ?? null) || offer.quantity !== item.quantity) {
    throw new AppError(400, "The offer is for a different item or quantity");
  }
  const { count } = await tx.offer.updateMany({ where: { id: offer.id, status: "ACCEPTED" }, data: { status: "USED" } });
  if (!count) throw new AppError(409, "That offer was just used");
  return offer;
};

module.exports = {
  codeProblem,
  codeAmount,
  listCodes,
  createCode,
  updateCode,
  removeCode,
  checkCodePublic,
  useCodeInTx,
  listFlashSales,
  createFlashSale,
  endFlashSale,
  listBundles,
  createBundle,
  setBundleActive,
  publicBundles,
  makeOffer,
  getOfferPublic,
  listOffers,
  decideOffer,
  useOfferInTx,
};
