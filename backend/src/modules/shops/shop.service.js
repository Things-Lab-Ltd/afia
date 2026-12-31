const { current } = require("../../utils/requestContext");
const prisma = require("../../config/prismaClient");
const { canTakeOnline } = require("../payments/checkout.service");
const AppError = require("../../utils/AppError");
const { uniqueSlug } = require("../../utils/slug");
const { claimForNewShop } = require("./subdomain.service");
const { normalizeDesign } = require("./design");
const { withFlash } = require("../promotions/flash");
const { publicBundles } = require("../promotions/promo.service");
const { recordShopSearch } = require("../stats/stats.service");
const { DAY_MS, periodStarts, watDateStart } = require("../../utils/time");
const { saveImage, deleteImage } = require("../../services/storage.service");
const { getShopAccess, getOwnedShop } = require("../access/access.service");
const { permissionsFor, DEVICE_DENIED } = require("../access/permissions");
const { logActivity } = require("../activity/activity.service");
const { publicProductSelect, serializePublicProduct } = require("../products/product.serialize");
const { guessState } = require("../../utils/states");

const publicIdFromUrl = (url) => {
  if (!url) return null;
  const local = url.match(/\/uploads\/(.+)$/);
  return local ? `local:${local[1]}` : null;
};

const shopListInclude = {
  category: { select: { id: true, name: true, slug: true } },
  _count: { select: { products: true, devices: { where: { revokedAt: null } } } },
  dedicatedAccount: { select: { accountNumber: true, accountName: true, bankName: true, active: true } },
};

// On a shared shop phone the app hides what the server would refuse there anyway.
// shopAccount: the shop's Afia account number, once it works. Buyers pay into it and the sale confirms itself.
const withRole = ({ dedicatedAccount: acct, ...shop }, role) => {
  const onShopPhone = Boolean(current().device);
  const permissions = permissionsFor(role).filter((p) => !onShopPhone || !DEVICE_DENIED.includes(p));
  const shopAccount = acct?.active && acct.accountNumber ? { accountNumber: acct.accountNumber, accountName: acct.accountName, bankName: acct.bankName } : null;
  return { ...shop, shopAccount, myRole: role, permissions, onShopPhone };
};

// Shops the user owns, then shops they work in.
const listMyShops = async (userId) => {
  // On a shared shop phone, only that phone's shop.
  const only = current().device ? { shopId: current().device.shopId } : {};
  const [owned, memberships] = await Promise.all([
    prisma.shop.findMany({ where: { ownerId: userId, ...(only.shopId && { id: only.shopId }) }, orderBy: { createdAt: "asc" }, include: shopListInclude }),
    prisma.shopMember.findMany({
      where: { userId, status: "ACTIVE", ...only },
      orderBy: { createdAt: "asc" },
      include: { shop: { include: shopListInclude } },
    }),
  ]);
  return [...owned.map((s) => withRole(s, "OWNER")), ...memberships.map((m) => withRole(m.shop, m.role))];
};

const getShopForUser = async (shopId, userId) => {
  const { shop, role } = await getShopAccess(shopId, userId, "shop.view");
  const full = await prisma.shop.findUnique({ where: { id: shop.id }, include: shopListInclude });
  return withRole(full, role);
};

// The seller's state, or a guess from the pin when they didn't pick one.
const withState = (data, latitude, longitude) =>
  data.state || latitude == null || longitude == null ? data : { ...data, state: guessState(latitude, longitude) };

const createShop = async (user, { username, inviteCode, ...input }) => {
  const data = withState(input, input.latitude, input.longitude);
  // Checked before the shop exists, so a wrong code can be fixed without a half-made shop.
  // Someone already counted (from an invite link) just goes on.
  let referrer = null;
  if (inviteCode) {
    referrer = await require("../growth/referral.service")
      .referrerFor(user, inviteCode)
      .catch((err) => {
        if (err.code === "ALREADY_REFERRED") return null;
        throw err;
      });
  }
  // The username the owner picked (it's the store link), or a free one from the shop name.
  const shop = await prisma.$transaction(async (tx) => {
    const subdomain = await claimForNewShop(tx, username, data.name);
    try {
      const created = await tx.shop.create({ data: { ...data, ownerId: user.id, slug: uniqueSlug(data.name), subdomain } });
      if (referrer) await tx.referral.createMany({ data: [{ referrerId: referrer.id, referredUserId: user.id }], skipDuplicates: true });
      return created;
    } catch (err) {
      if (err.code === "P2002" && String(err.meta?.target ?? "").includes("subdomain")) {
        throw new AppError(409, "Another shop just took that username. Try another.", { username: "Taken" }, "USERNAME_TAKEN");
      }
      throw err;
    }
  });
  await logActivity(null, {
    shopId: shop.id,
    actor: user,
    action: "shop.created",
    entityType: "shop",
    entityId: shop.id,
    summary: `Created ${shop.type === "ONLINE" ? "online store" : "shop"} "${shop.name}"`,
  });
  return withRole(shop, "OWNER");
};

const changedFields = (before, data) =>
  Object.keys(data).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(data[k] ?? null));

const updateShop = async (shopId, user, input) => {
  let data = input;
  const { shop } = await getShopAccess(shopId, user.id, "shop.edit");
  if (shop.status === "SUSPENDED") throw new AppError(403, "This shop is suspended");

  const type = data.type ?? shop.type;
  const latitude = data.latitude !== undefined ? data.latitude : shop.latitude;
  const longitude = data.longitude !== undefined ? data.longitude : shop.longitude;
  if (type === "PHYSICAL" && (latitude == null || longitude == null)) {
    throw new AppError(400, "Drop a pin on the map so buyers can find your shop");
  }

  // A verified location that moves, or a shop that goes online-only, has to be checked again.
  const moved = latitude !== shop.latitude || longitude !== shop.longitude || type !== shop.type;
  const reverify = moved && shop.verifiedAt
    ? { verifiedAt: null, ...(shop.status === "VERIFIED" && { status: "UNVERIFIED" }) }
    : {};
  // Editing after a rejection puts the shop back in the verification queue.
  const requeue = shop.rejectionReason ? { rejectionReason: null } : {};

  // A pin moved with no state given (and none stored yet): guess it from the new pin.
  if (data.state === undefined && !shop.state && latitude != null) data = withState(data, latitude, longitude);
  const fields = changedFields(shop, data);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.shop.update({ where: { id: shopId }, data: { ...data, ...reverify, ...requeue } });
    if (fields.length) {
      await logActivity(tx, {
        shopId,
        actor: user,
        action: "shop.updated",
        entityType: "shop",
        entityId: shopId,
        summary: `Updated shop details (${fields.join(", ")})`,
        data: { fields, ...(reverify.verifiedAt === null && { verificationReset: true }) },
      });
    }
    return updated;
  });
};

const deleteShop = async (shopId, user) => {
  const shop = await getOwnedShop(shopId, user.id);
  const images = await prisma.productImage.findMany({
    where: { product: { shopId } },
    select: { publicId: true },
  });
  await prisma.shop.delete({ where: { id: shopId } });
  await logActivity(null, {
    shopId,
    actor: user,
    action: "shop.deleted",
    entityType: "shop",
    entityId: shopId,
    summary: `Deleted shop "${shop.name}"`,
  });
  await Promise.all([
    ...images.map((img) => deleteImage(img.publicId)),
    deleteImage(publicIdFromUrl(shop.logoUrl)),
    deleteImage(publicIdFromUrl(shop.coverUrl)),
    deleteImage(publicIdFromUrl(shop.shopFrontUrl)),
  ]);
};

const IMAGE_FIELDS = {
  logo: { field: "logoUrl", width: 400, label: "logo" },
  cover: { field: "coverUrl", width: undefined, label: "cover photo" },
  front: { field: "shopFrontUrl", width: undefined, label: "shop-front photo" },
};

// kind is "logo", "cover" or "front" (a photo of the shop entrance, used to confirm the location).
const setShopImage = async (shopId, user, kind, file) => {
  const { shop } = await getShopAccess(shopId, user.id, "shop.edit");
  const { field, width, label } = IMAGE_FIELDS[kind];
  const { url } = await saveImage(file.buffer, `shops/${shopId}`, width);
  const updated = await prisma.shop.update({ where: { id: shopId }, data: { [field]: url } });
  await deleteImage(publicIdFromUrl(shop[field]));
  await logActivity(null, {
    shopId,
    actor: user,
    action: "shop.image",
    entityType: "shop",
    entityId: shopId,
    summary: `Changed the ${label}`,
  });
  return updated;
};

// Start of an Enugu calendar date ("2026-12-14") as a UTC instant.

const setClosed = async (shopId, user, { reopenOn, note }) => {
  await getShopAccess(shopId, user.id, "shop.status");
  let data;
  let summary;
  if (reopenOn === null) {
    data = { closedUntil: null, closedNote: null };
    summary = "Opened the shop again";
  } else {
    const until = watDateStart(reopenOn);
    const today = periodStarts().today;
    if (Number.isNaN(until.getTime()) || until <= today) throw new AppError(400, "Pick a day after today");
    if (until.getTime() - today.getTime() > 60 * DAY_MS) throw new AppError(400, "You can close for up to 60 days");
    data = { closedUntil: until, closedNote: note ?? null };
    summary = `Marked the shop closed until ${reopenOn}${note ? ` (${note})` : ""}`;
  }
  return prisma.$transaction(async (tx) => {
    const updated = await tx.shop.update({ where: { id: shopId }, data });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: reopenOn === null ? "shop.reopened" : "shop.closed",
      entityType: "shop",
      entityId: shopId,
      summary,
    });
    return updated;
  });
};

const setStaffRules = async (shopId, user, { staffMaxDiscountBps }) => {
  const { shop } = await getShopAccess(shopId, user.id, "staff.manage");
  if (shop.staffMaxDiscountBps === staffMaxDiscountBps) return shop;
  return prisma.$transaction(async (tx) => {
    const updated = await tx.shop.update({ where: { id: shopId }, data: { staffMaxDiscountBps } });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "shop.rules",
      entityType: "shop",
      entityId: shopId,
      summary: `Staff discount limit: ${shop.staffMaxDiscountBps / 100}% → ${staffMaxDiscountBps / 100}%`,
    });
    return updated;
  });
};

const publicShopSelect = {
  id: true,
  type: true,
  name: true,
  slug: true,
  subdomain: true,
  description: true,
  phone: true,
  whatsapp: true,
  logoUrl: true,
  coverUrl: true,
  shopFrontUrl: true,
  latitude: true,
  longitude: true,
  addressLine: true,
  building: true,
  floor: true,
  line: true,
  shopNumber: true,
  landmark: true,
  area: true,
  state: true,
  hours: true,
  closedUntil: true,
  closedNote: true,
  status: true,
  category: { select: { id: true, name: true, slug: true } },
};

// "Visit in store" badge: a physical shop whose location the Afia team has confirmed.
const visitInStore = (shop) => shop.type === "PHYSICAL" && shop.status === "VERIFIED";

// closedUntil in the past means the shop is open again; hide it so clients don't have to check.
const withLiveStatus = (shop) => {
  const closed = shop.closedUntil && new Date(shop.closedUntil) > new Date();
  return {
    ...shop,
    closedUntil: closed ? shop.closedUntil : null,
    closedNote: closed ? shop.closedNote : null,
    visitInStore: visitInStore(shop),
  };
};

// Storefront: shop details, its design, the first page of products, featured items and categories.
// More products come page by page from listPublicProducts, so a big catalogue stays light.
const PUBLIC_PAGE = 24;
const activeProducts = (shopId, extra = {}) => ({ shopId, isActive: true, ...extra });

const encodeCursor = (p) => Buffer.from(`${p.createdAt.toISOString()}|${p.id}`).toString("base64url");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const decodeCursor = (cursor) => {
  if (!cursor) return null;
  const [at, id] = Buffer.from(String(cursor), "base64url").toString().split("|");
  const date = new Date(at);
  if (!id || !UUID.test(id) || Number.isNaN(date.getTime())) throw new AppError(400, "Bad page cursor");
  return { createdAt: date, id };
};

const productPage = async (shopId, { cursor, q, category } = {}) => {
  const after = decodeCursor(cursor);
  const where = activeProducts(shopId, {
    ...(q && { name: { contains: String(q).trim().slice(0, 60), mode: "insensitive" } }),
    AND: [
      // A store-page button: one of the shop's own categories, or one of Afia's (ids never clash).
      ...(category && UUID.test(String(category))
        ? [{ OR: [{ categoryId: String(category) }, { collections: { some: { id: String(category) } } }] }]
        : []),
      ...(after ? [{ OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] }] : []),
    ],
  });
  const rows = await prisma.product.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PUBLIC_PAGE + 1,
    select: { ...publicProductSelect, createdAt: true, categoryId: true },
  });
  const more = rows.length > PUBLIC_PAGE;
  const page = rows.slice(0, PUBLIC_PAGE);
  return {
    products: await withFlash(shopId, page.map(({ createdAt, ...p }) => serializePublicProduct(p))),
    nextCursor: more ? encodeCursor(page[page.length - 1]) : null,
  };
};

// The store page's category buttons. The shop's own categories, in the seller's order, when any has a
// product on sale; otherwise the Afia categories its products are in, biggest first.
const storeButtons = (own, categories, counts) => {
  const mine = own.filter((c) => c._count.products > 0).map((c) => ({ id: c.id, name: c.name, slug: null, count: c._count.products }));
  if (mine.length) return mine.slice(0, 30);
  return categories
    .map((c) => ({ ...c, count: counts.get(c.id) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 12);
};

const findPublicShop = async (slug) => {
  const shop = await prisma.shop.findUnique({
    where: { slug: String(slug) },
    select: {
      ...publicShopSelect, design: true, acceptsOrders: true,
      cardPayments: true, layaway: true, layawayDays: true, layawayMinBps: true, kycStatus: true, ratingCount: true, ratingSum: true,
      payout: { select: { subaccountCode: true, provider: true } },
    },
  });
  if (!shop || shop.status === "SUSPENDED") throw new AppError(404, "Shop not found");
  return shop;
};

const getPublicShop = async (slug) => {
  const { design: stored, acceptsOrders, cardPayments, layaway, layawayDays, layawayMinBps, kycStatus, ratingCount, ratingSum, payout, ...shop } = await findPublicShop(slug);
  const online = canTakeOnline({ cardPayments, kycStatus, payout });
  const design = normalizeDesign(stored, shop.type);
  const featuredIds = design.featured.productIds;
  const [first, productCount, featured, groups, ownCollections, zones, followers] = await Promise.all([
    productPage(shop.id),
    prisma.product.count({ where: activeProducts(shop.id) }),
    featuredIds.length
      ? prisma.product.findMany({ where: activeProducts(shop.id, { id: { in: featuredIds } }), select: publicProductSelect })
      : [],
    prisma.product.groupBy({ by: ["categoryId"], where: activeProducts(shop.id, { categoryId: { not: null } }), _count: { _all: true } }),
    prisma.shopCollection.findMany({
      where: { shopId: shop.id },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, _count: { select: { products: { where: { isActive: true } } } } },
    }),
    prisma.deliveryZone.findMany({ where: { shopId: shop.id }, orderBy: { position: "asc" }, select: { id: true, name: true, feeKobo: true } }),
    require("../buyers/followers.service").publicFollowers(shop.id),
  ]);
  const bundles = await publicBundles(shop.id);
  const categories = groups.length
    ? await prisma.category.findMany({ where: { id: { in: groups.map((g) => g.categoryId) } }, select: { id: true, name: true, slug: true } })
    : [];
  const counts = new Map(groups.map((g) => [g.categoryId, g._count._all]));
  // Only products still on sale, in the order the seller picked; the stored list may be stale.
  const byId = new Map((await withFlash(shop.id, featured.map(serializePublicProduct))).map((p) => [p.id, p]));
  design.featured.productIds = featuredIds.filter((id) => byId.has(id));
  return withLiveStatus({
    ...shop,
    design,
    // How buyers can order and pay.
    ordering: {
      acceptsOrders,
      pickup: shop.type === "PHYSICAL",
      zones,
      payOnline: online,
      layaway: online && layaway ? { days: layawayDays, minBps: layawayMinBps } : null,
    },
    verifiedSeller: kycStatus === "VERIFIED",
    rating: ratingCount ? { average: Math.round((ratingSum / ratingCount) * 10) / 10, count: ratingCount } : null,
    // Only once there are enough to be worth showing (null before).
    followers,
    productCount,
    bundles,
    products: first.products,
    nextCursor: first.nextCursor,
    featured: design.featured.productIds.map((id) => byId.get(id)),
    collections: storeButtons(ownCollections, categories, counts),
  });
};

const listPublicProducts = async (slug, query, ua = null) => {
  const shop = await findPublicShop(slug);
  // A new search (not "show more") counts towards the shop's top searches.
  if (query.q && !query.cursor && !query.ids) recordShopSearch(shop.id, query.q, ua);
  // The cart asks for the current price and stock of what's in it (up to 30 items).
  if (query.ids) {
    const ids = [...new Set(String(query.ids).split(","))].filter((id) => UUID.test(id)).slice(0, 30);
    const rows = await prisma.product.findMany({ where: activeProducts(shop.id, { id: { in: ids } }), select: publicProductSelect });
    return { products: await withFlash(shop.id, rows.map(serializePublicProduct)), nextCursor: null };
  }
  return productPage(shop.id, query);
};

module.exports = {
  getOwnedShop,
  listMyShops,
  getShopForUser,
  createShop,
  updateShop,
  deleteShop,
  setShopImage,
  setClosed,
  setStaffRules,
  getPublicShop,
  listPublicProducts,
  publicShopSelect,
  withLiveStatus,
  visitInStore,
  watDateStart,
};
