const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { periodStarts } = require("../../utils/time");
const { logActivity, listActivity } = require("../activity/activity.service");
const { notify } = require("../notifications/notification.service");

// Physical shops waiting for the Afia team to confirm their location.
const QUEUE_WHERE = { type: "PHYSICAL", status: "UNVERIFIED", rejectionReason: null };

const paidTotals = (since) =>
  prisma.invoice.aggregate({
    where: { status: "PAID", ...(since && { paidAt: { gte: since } }) },
    _sum: { totalKobo: true },
    _count: true,
  });

const getStats = async () => {
  const starts = periodStarts();
  const [users, shopGroups, products, staff, queue, today, week, all, newShopsWeek] = await Promise.all([
    prisma.user.count(),
    prisma.shop.groupBy({ by: ["type", "status"], _count: true }),
    prisma.product.count(),
    prisma.shopMember.count({ where: { status: "ACTIVE" } }),
    prisma.shop.count({ where: QUEUE_WHERE }),
    paidTotals(starts.today),
    paidTotals(starts.week),
    paidTotals(null),
    prisma.shop.count({ where: { createdAt: { gte: starts.week } } }),
  ]);
  const shops = { total: 0, physical: 0, online: 0, verified: 0, unverified: 0, suspended: 0 };
  for (const g of shopGroups) {
    shops.total += g._count;
    shops[g.type.toLowerCase()] += g._count;
    shops[g.status.toLowerCase()] += g._count;
  }
  const toPeriod = (a) => ({ salesKobo: Number(a._sum.totalKobo ?? 0), count: a._count });
  return {
    users,
    shops,
    newShopsThisWeek: newShopsWeek,
    products,
    activeStaff: staff,
    verificationQueue: queue,
    sales: { today: toPeriod(today), week: toPeriod(week), allTime: toPeriod(all) },
  };
};

const shopRowSelect = {
  id: true,
  name: true,
  slug: true,
  type: true,
  status: true,
  rejectionReason: true,
  suspendedAt: true,
  suspendedReason: true,
  area: true,
  building: true,
  line: true,
  shopNumber: true,
  logoUrl: true,
  shopFrontUrl: true,
  createdAt: true,
  verifiedAt: true,
  owner: { select: { id: true, name: true, phone: true, email: true } },
  category: { select: { name: true } },
  _count: { select: { products: true, invoices: true, members: true } },
};

const listShops = async ({ status, type, q, queue, cursor, limit }) => {
  const where = queue
    ? QUEUE_WHERE
    : {
        ...(status && { status }),
        ...(type && { type }),
        ...(q && {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { slug: { contains: q.toLowerCase() } },
            { owner: { phone: { contains: q.replace(/^0/, "") } } },
            { owner: { email: { contains: q.trim().toLowerCase() } } },
          ],
        }),
      };
  const rows = await prisma.shop.findMany({
    where,
    // The queue is first come, first served; everything else newest first.
    orderBy: queue ? [{ createdAt: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    select: shopRowSelect,
  });
  const hasMore = rows.length > limit;
  return { shops: rows.slice(0, limit), nextCursor: hasMore ? rows[limit - 1].id : null };
};

const getShop = async (shopId) => {
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    include: {
      owner: { select: { id: true, name: true, phone: true, email: true, createdAt: true } },
      category: { select: { name: true } },
      members: { select: { id: true, name: true, phone: true, role: true, status: true } },
      _count: { select: { products: true, invoices: true, reports: true, disputes: true } },
      kycChecks: { orderBy: { createdAt: "desc" }, take: 5, select: { kind: true, status: true, idLast4: true, nameOnRecord: true, failureReason: true, createdAt: true } },
    },
  });
  if (!shop) throw new AppError(404, "Shop not found");
  const [{ activity }, paid] = await Promise.all([
    listActivity(shopId, { limit: 20 }),
    prisma.invoice.aggregate({ where: { shopId, status: "PAID" }, _sum: { totalKobo: true }, _count: true }),
  ]);
  return { ...shop, activity, paidSales: { salesKobo: Number(paid._sum.totalKobo ?? 0), count: paid._count } };
};

const ACTIONS = {
  verify: (shop) => {
    if (shop.type !== "PHYSICAL") throw new AppError(400, "Only physical shops get the \"Visit in store\" badge");
    if (shop.status === "SUSPENDED") throw new AppError(400, "Lift the suspension first");
    return { data: { status: "VERIFIED", verifiedAt: new Date(), rejectionReason: null }, summary: "Location confirmed — \"Visit in store\" badge given" };
  },
  reject: (shop, reason) => {
    if (shop.status === "SUSPENDED") throw new AppError(400, "Lift the suspension first");
    return { data: { status: "UNVERIFIED", verifiedAt: null, rejectionReason: reason }, summary: `Verification declined: ${reason}` };
  },
  suspend: (shop, reason) => {
    if (shop.status === "SUSPENDED") throw new AppError(400, "This shop is already suspended");
    return { data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: reason }, summary: `Shop suspended: ${reason}` };
  },
  // Restores the badge the shop had before, unless its pin moved while suspended.
  unsuspend: (shop) => {
    if (shop.status !== "SUSPENDED") throw new AppError(400, "This shop isn't suspended");
    const status = shop.verifiedAt && shop.type === "PHYSICAL" ? "VERIFIED" : "UNVERIFIED";
    return { data: { status, suspendedAt: null, suspendedReason: null }, summary: "Suspension lifted" };
  },
};

// What the owner is told (in the app, and by email when their email is confirmed).
const TELL_OWNER = {
  verify: (shop) => ({ type: "verified", title: `${shop.name} is verified`, body: "Afia confirmed your shop's location. Buyers now see the \"Visit in store\" badge on your shop.", url: "/dashboard" }),
  reject: (shop, reason) => ({ type: "rejected", title: `We couldn't verify ${shop.name} yet`, body: `Reason: ${reason}. Fix this and Afia will check again.`, url: "/dashboard/store" }),
  suspend: (shop, reason) => ({ type: "suspended", title: `${shop.name} has been suspended`, body: `Reason: ${reason}. Buyers can't see your shop for now. Contact Afia to sort it out.`, url: "/dashboard" }),
  unsuspend: (shop) => ({ type: "unsuspended", title: `${shop.name} is back on Afia`, body: "The suspension has been lifted. Buyers can find your shop and order again.", url: "/dashboard" }),
};

const applyAction = async (shopId, admin, action, reason) => {
  const shop = await prisma.shop.findUnique({ where: { id: shopId } });
  if (!shop) throw new AppError(404, "Shop not found");
  const { data, summary } = ACTIONS[action](shop, reason);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.shop.update({ where: { id: shopId }, data, select: shopRowSelect });
    const told = TELL_OWNER[action](shop, reason);
    await notify(tx, { userIds: [shop.ownerId], shopId, type: `shop.${told.type}`, title: told.title, body: told.body, url: told.url });
    await logActivity(tx, {
      shopId,
      actor: { ...admin, name: `Afia team (${admin.name || admin.phone})` },
      action: `admin.${action}`,
      entityType: "shop",
      entityId: shopId,
      summary,
      ...(reason && { data: { reason } }),
    });
    return updated;
  });
};

// Seller ID checks waiting for a person (e.g. an ID already used by a suspended shop).
const pendingKyc = () =>
  prisma.shop.findMany({
    where: { kycStatus: "PENDING" },
    orderBy: { updatedAt: "asc" },
    take: 100,
    select: { id: true, name: true, slug: true, status: true, owner: { select: { name: true, phone: true, email: true } }, kycChecks: { orderBy: { createdAt: "desc" }, take: 1, select: { kind: true, idLast4: true, nameOnRecord: true, failureReason: true, createdAt: true } } },
  });

module.exports = { pendingKyc, getStats, listShops, getShop, applyAction, QUEUE_WHERE };
