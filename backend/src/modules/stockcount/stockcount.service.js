const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { logActivity } = require("../activity/activity.service");
const { notify, shopRecipients } = require("../notifications/notification.service");
const { lockProduct, lockVariant, moveStock } = require("../sales/invoice.service");

const lineSchema = z.object({
  productId: z.uuid(),
  variantId: z.uuid().optional(),
  countedQty: z.number().int().min(0).max(1_000_000),
});

const createCountSchema = z.object({
  lines: z
    .array(lineSchema)
    .min(1, "Count at least one product")
    .max(200)
    .refine((ls) => new Set(ls.map((l) => `${l.productId}:${l.variantId ?? ""}`)).size === ls.length, "Each product appears once"),
  note: z.string().trim().max(300).optional(),
  // Owners and managers can apply straight away instead of reviewing later.
  apply: z.boolean().default(false),
});

const listCountsSchema = z.object({
  status: z.enum(["SUBMITTED", "APPLIED", "DISCARDED"]).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const countInclude = { lines: { orderBy: { name: "asc" } } };

// Staff count blind: they never see what the system expected.
const forRole = (count, role) => {
  if (can(role, "stock.adjust")) return count;
  const { differences, ...rest } = count;
  return { ...rest, lines: count.lines.map(({ expectedQty, ...l }) => l) };
};

// Reads each counted item's current stock (the "expected" snapshot) and checks it belongs here.
const snapshotLines = async (shopId, lines) => {
  const products = await prisma.product.findMany({
    where: { id: { in: [...new Set(lines.map((l) => l.productId))] }, shopId },
    select: { id: true, name: true, quantity: true, variants: { where: { isActive: true }, select: { id: true, name: true, quantity: true } } },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  return lines.map((l) => {
    const p = byId.get(l.productId);
    if (!p) throw new AppError(400, "One of the products isn't in this shop");
    if (p.variants.length && !l.variantId) throw new AppError(400, `Count each option of ${p.name} separately`);
    const v = l.variantId ? p.variants.find((x) => x.id === l.variantId) : null;
    if (l.variantId && !v) throw new AppError(400, `That option of ${p.name} isn't available`);
    return {
      productId: p.id,
      variantId: v?.id ?? null,
      name: v ? `${p.name} — ${v.name}` : p.name,
      expectedQty: v ? v.quantity : p.quantity,
      countedQty: l.countedQty,
    };
  });
};

// Moves stock by each line's difference, as measured when it was counted. Sales since then stay.
// Never takes stock below zero.
const applyInTx = async (tx, count, user) => {
  let moved = 0;
  for (const line of count.lines) {
    const diff = line.countedQty - line.expectedQty;
    if (diff === 0 || !line.productId) continue;
    const row = line.variantId ? await lockVariant(tx, line.variantId) : await lockProduct(tx, line.productId);
    if (!row) continue;
    const change = Math.max(diff, -row.quantity);
    if (change === 0) continue;
    await moveStock(tx, {
      productId: line.productId,
      variantId: line.variantId,
      change,
      reason: "COUNT",
      note: `Stock count by ${count.countedByName}`,
      userId: user.id,
    });
    moved += 1;
  }
  return moved;
};

const claim = async (tx, countId, status, user) => {
  const { count } = await tx.stockCount.updateMany({
    where: { id: countId, status: "SUBMITTED" },
    data: { status, appliedById: user.id, decidedAt: new Date() },
  });
  if (count === 0) throw new AppError(409, "This count was already dealt with");
};

const createCount = async (shopId, user, { lines, note, apply }) => {
  const { role } = await getShopAccess(shopId, user.id, "stock.count");
  if (apply && !can(role, "stock.adjust")) throw new AppError(403, "Only the owner or a manager can apply a count");
  const snapshot = await snapshotLines(shopId, lines);
  const differences = snapshot.filter((l) => l.countedQty !== l.expectedQty).length;
  const name = user.name || user.phone;

  const created = await prisma.$transaction(async (tx) => {
    const count = await tx.stockCount.create({
      data: { shopId, countedById: user.id, countedByName: name, note: note || null, differences, lines: { create: snapshot } },
      include: countInclude,
    });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "stock.counted",
      entityType: "stockCount",
      entityId: count.id,
      summary: `Counted ${snapshot.length} item${snapshot.length === 1 ? "" : "s"}: ${differences ? `${differences} different` : "all matched"}`,
      data: { differences },
    });
    if (apply) {
      await claim(tx, count.id, "APPLIED", user);
      await applyInTx(tx, count, user);
    } else {
      await notify(tx, {
        userIds: await shopRecipients(tx, shopId, "stock.adjust", { exclude: [user.id] }),
        shopId,
        type: "stock.counted",
        title: differences ? `Stock count: ${differences} difference${differences === 1 ? "" : "s"}` : "Stock count: all matched",
        body: `${name} counted ${snapshot.length} item${snapshot.length === 1 ? "" : "s"}. Review and apply.`,
        url: `/dashboard/counts/${count.id}`,
      });
    }
    return tx.stockCount.findUnique({ where: { id: count.id }, include: countInclude });
  });
  return forRole(created, role);
};

const loadCount = async (shopId, countId) => {
  const count = await prisma.stockCount.findUnique({ where: { id: countId }, include: countInclude });
  if (!count || count.shopId !== shopId) throw new AppError(404, "Count not found");
  return count;
};

const decide = async (shopId, countId, user, action) => {
  await getShopAccess(shopId, user.id, "stock.adjust");
  const count = await loadCount(shopId, countId);
  await prisma.$transaction(async (tx) => {
    await claim(tx, countId, action === "apply" ? "APPLIED" : "DISCARDED", user);
    const moved = action === "apply" ? await applyInTx(tx, count, user) : 0;
    await logActivity(tx, {
      shopId,
      actor: user,
      action: action === "apply" ? "stock.countApplied" : "stock.countDiscarded",
      entityType: "stockCount",
      entityId: countId,
      summary:
        action === "apply"
          ? `Applied ${count.countedByName}'s stock count: ${moved} item${moved === 1 ? "" : "s"} changed`
          : `Discarded ${count.countedByName}'s stock count`,
    });
  });
  return loadCount(shopId, countId);
};

const visibility = (role, userId) => (can(role, "stock.adjust") ? {} : { countedById: userId });

const getCount = async (shopId, countId, userId) => {
  const { role } = await getShopAccess(shopId, userId, "stock.count");
  const count = await loadCount(shopId, countId);
  if (!can(role, "stock.adjust") && count.countedById !== userId) throw new AppError(404, "Count not found");
  return forRole(count, role);
};

const listCounts = async (shopId, userId, { status, cursor, limit }) => {
  const { role } = await getShopAccess(shopId, userId, "stock.count");
  const rows = await prisma.stockCount.findMany({
    where: { shopId, ...visibility(role, userId), ...(status && { status }) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    include: { _count: { select: { lines: true } } },
  });
  const hasMore = rows.length > limit;
  const counts = rows.slice(0, limit).map((c) => (can(role, "stock.adjust") ? c : (({ differences, ...rest }) => rest)(c)));
  return { counts, nextCursor: hasMore ? rows[limit - 1].id : null };
};

module.exports = { createCountSchema, listCountsSchema, createCount, decide, getCount, listCounts };
