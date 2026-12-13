const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { watDate, watDateStart, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { lockProduct, lockVariant, moveStock } = require("../sales/invoice.service");

const personSelect = { select: { id: true, name: true, phone: true } };
const purchaseInclude = {
  items: { orderBy: { name: "asc" } },
  payments: { orderBy: { paidAt: "asc" }, include: { paidBy: personSelect } },
  supplier: { select: { id: true, name: true, phone: true } },
  createdBy: personSelect,
};
const label = (p) => `PUR-${String(p.number).padStart(4, "0")}`;
const MAX_TOTAL_KOBO = BigInt(Number.MAX_SAFE_INTEGER);

// ---- Suppliers ----

const listSuppliers = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "purchase.manage");
  const [suppliers, owed] = await Promise.all([
    prisma.supplier.findMany({ where: { shopId }, orderBy: { name: "asc" }, select: { id: true, name: true, phone: true, note: true } }),
    prisma.purchase.groupBy({
      by: ["supplierId"],
      where: { shopId, supplierId: { not: null }, paidKobo: { lt: prisma.purchase.fields.totalKobo } },
      _sum: { totalKobo: true, paidKobo: true },
    }),
  ]);
  const owedBy = new Map(owed.map((o) => [o.supplierId, Number((o._sum.totalKobo ?? 0n) - (o._sum.paidKobo ?? 0n))]));
  const rows = suppliers.map((s) => ({ ...s, owedKobo: owedBy.get(s.id) ?? 0 })).sort((a, b) => b.owedKobo - a.owedKobo || a.name.localeCompare(b.name));
  return { suppliers: rows, totalOwedKobo: rows.reduce((n, s) => n + s.owedKobo, 0) };
};

const createSupplier = async (shopId, user, data) => {
  await getShopAccess(shopId, user.id, "purchase.manage");
  try {
    return await prisma.supplier.create({ data: { shopId, name: data.name, phone: data.phone, note: data.note || null }, select: { id: true, name: true, phone: true, note: true } });
  } catch (err) {
    if (err.code === "P2002") throw new AppError(409, "You already have a supplier with that phone number");
    throw err;
  }
};

const loadSupplier = async (shopId, supplierId) => {
  const supplier = await prisma.supplier.findUnique({ where: { id: supplierId } });
  if (!supplier || supplier.shopId !== shopId) throw new AppError(404, "Supplier not found");
  return supplier;
};

const updateSupplier = async (shopId, supplierId, user, data) => {
  await getShopAccess(shopId, user.id, "purchase.manage");
  await loadSupplier(shopId, supplierId);
  try {
    return await prisma.supplier.update({ where: { id: supplierId }, data: { name: data.name, phone: data.phone, note: data.note || null }, select: { id: true, name: true, phone: true, note: true } });
  } catch (err) {
    if (err.code === "P2002") throw new AppError(409, "You already have a supplier with that phone number");
    throw err;
  }
};

const resolveSupplier = async (tx, shopId, input) => {
  if (!input) return null;
  if (input.id) {
    const found = await tx.supplier.findFirst({ where: { id: input.id, shopId } });
    if (!found) throw new AppError(400, "Supplier not found");
    return found;
  }
  if (input.phone) {
    return tx.supplier.upsert({ where: { shopId_phone: { shopId, phone: input.phone } }, update: {}, create: { shopId, name: input.name, phone: input.phone } });
  }
  return tx.supplier.create({ data: { shopId, name: input.name } });
};

// ---- Purchases ----

const purchasedAtFor = (date) => {
  if (!date || date === watDate()) return new Date();
  const start = watDateStart(date);
  if (Number.isNaN(start.getTime())) throw new AppError(400, "That isn't a real date");
  const today = watDateStart(watDate());
  if (start > today) throw new AppError(400, "That date is in the future");
  if (today.getTime() - start.getTime() > 366 * DAY_MS) throw new AppError(400, "Pick a date within the last year");
  return new Date(start.getTime() + DAY_MS / 2);
};

// Checks every line belongs to this shop and names it for the record.
const buildLines = async (shopId, items) => {
  const products = await prisma.product.findMany({
    where: { id: { in: [...new Set(items.map((i) => i.productId))] }, shopId },
    select: { id: true, name: true, variants: { where: { isActive: true }, select: { id: true, name: true } } },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  return items.map((i) => {
    const p = byId.get(i.productId);
    if (!p) throw new AppError(400, "One of the products isn't in this shop");
    if (p.variants.length && !i.variantId) throw new AppError(400, `Choose which option of ${p.name} you bought`);
    const v = i.variantId ? p.variants.find((x) => x.id === i.variantId) : null;
    if (i.variantId && !v) throw new AppError(400, `That option of ${p.name} isn't available`);
    const lineTotalKobo = BigInt(i.unitCostKobo) * BigInt(i.quantity);
    return {
      productId: p.id,
      variantId: v?.id ?? null,
      name: v ? `${p.name} — ${v.name}` : p.name,
      quantity: i.quantity,
      unitCostKobo: BigInt(i.unitCostKobo),
      lineTotalKobo,
    };
  });
};

const createPurchase = async (shopId, user, data) => {
  await getShopAccess(shopId, user.id, "purchase.manage");
  const lines = await buildLines(shopId, data.items);
  const totalKobo = lines.reduce((n, l) => n + l.lineTotalKobo, 0n);
  if (totalKobo > MAX_TOTAL_KOBO) throw new AppError(400, "That purchase is too large");
  const paidKobo = BigInt(data.paid?.amountKobo ?? 0);
  if (paidKobo > totalKobo) throw new AppError(400, "You can't pay more than the purchase total");
  const purchasedAt = purchasedAtFor(data.date);

  return prisma.$transaction(async (tx) => {
    const supplier = await resolveSupplier(tx, shopId, data.supplier);
    const { purchaseCounter } = await tx.shop.update({ where: { id: shopId }, data: { purchaseCounter: { increment: 1 } }, select: { purchaseCounter: true } });
    const purchase = await tx.purchase.create({
      data: {
        shopId,
        number: purchaseCounter,
        supplierId: supplier?.id ?? null,
        supplierName: supplier?.name ?? null,
        totalKobo,
        paidKobo,
        note: data.note || null,
        purchasedAt,
        createdById: user.id,
        items: { create: lines },
      },
    });
    for (const line of lines) {
      // Lock first so stock and cost change together with any sale happening now.
      if (line.variantId) await lockVariant(tx, line.variantId);
      else await lockProduct(tx, line.productId);
      await moveStock(tx, {
        productId: line.productId,
        variantId: line.variantId,
        change: line.quantity,
        reason: "PURCHASE",
        purchaseId: purchase.id,
        note: `${label(purchase)}${supplier ? ` from ${supplier.name}` : ""}`,
        userId: user.id,
      });
      if (data.updateCost) {
        if (line.variantId) await tx.productVariant.update({ where: { id: line.variantId }, data: { costKobo: line.unitCostKobo } });
        else await tx.product.update({ where: { id: line.productId }, data: { costKobo: line.unitCostKobo } });
      }
    }
    if (paidKobo > 0n) {
      await tx.supplierPayment.create({ data: { shopId, purchaseId: purchase.id, amountKobo: paidKobo, method: data.paid.method, paidById: user.id, paidAt: purchasedAt } });
    }
    const owed = totalKobo - paidKobo;
    const units = lines.reduce((n, l) => n + l.quantity, 0);
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "stock.purchased",
      entityType: "purchase",
      entityId: purchase.id,
      summary: `Bought ${units} item${units === 1 ? "" : "s"} for ${naira(totalKobo)}${supplier ? ` from ${supplier.name}` : ""} · ${label(purchase)}${
        owed > 0n ? ` · ${naira(owed)} owed` : ""
      }`,
      data: { totalKobo: Number(totalKobo), paidKobo: Number(paidKobo) },
    });
    return tx.purchase.findUnique({ where: { id: purchase.id }, include: purchaseInclude });
  });
};

const loadPurchase = async (shopId, purchaseId) => {
  const purchase = await prisma.purchase.findUnique({ where: { id: purchaseId }, include: purchaseInclude });
  if (!purchase || purchase.shopId !== shopId) throw new AppError(404, "Purchase not found");
  return purchase;
};

const getPurchase = async (shopId, purchaseId, userId) => {
  await getShopAccess(shopId, userId, "purchase.manage");
  return loadPurchase(shopId, purchaseId);
};

const paySupplier = async (shopId, purchaseId, user, { amountKobo, method, note }) => {
  await getShopAccess(shopId, user.id, "purchase.manage");
  const purchase = await loadPurchase(shopId, purchaseId);
  return prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw`SELECT "paidKobo", "totalKobo" FROM "Purchase" WHERE id = ${purchaseId} FOR UPDATE`;
    const left = BigInt(row.totalKobo) - BigInt(row.paidKobo);
    if (left <= 0n) throw new AppError(409, "This purchase is already paid off");
    if (BigInt(amountKobo) > left) throw new AppError(400, `That's more than you owe. Only ${naira(left)} is left.`);
    await tx.supplierPayment.create({ data: { shopId, purchaseId, amountKobo, method, note: note || null, paidById: user.id } });
    await tx.purchase.update({ where: { id: purchaseId }, data: { paidKobo: { increment: amountKobo } } });
    const remaining = left - BigInt(amountKobo);
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "stock.supplierPaid",
      entityType: "purchase",
      entityId: purchaseId,
      summary: `Paid ${purchase.supplierName ?? "supplier"} ${naira(amountKobo)} (${method.toLowerCase()}) for ${label(purchase)} · ${
        remaining > 0n ? `${naira(remaining)} left` : "paid off"
      }`,
    });
    return tx.purchase.findUnique({ where: { id: purchaseId }, include: purchaseInclude });
  });
};

const listPurchases = async (shopId, userId, { supplierId, owing, cursor, limit }) => {
  await getShopAccess(shopId, userId, "purchase.manage");
  const rows = await prisma.purchase.findMany({
    where: { shopId, ...(supplierId && { supplierId }), ...(owing && { paidKobo: { lt: prisma.purchase.fields.totalKobo } }) },
    orderBy: [{ purchasedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    include: { _count: { select: { items: true } }, supplier: { select: { id: true, name: true } } },
  });
  const hasMore = rows.length > limit;
  return { purchases: rows.slice(0, limit), nextCursor: hasMore ? rows[limit - 1].id : null };
};

module.exports = { listSuppliers, createSupplier, updateSupplier, createPurchase, getPurchase, paySupplier, listPurchases };
