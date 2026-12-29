const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");

// A seller's own categories ("Ankara", "New arrivals"). Stored as ShopCollection; sellers see "categories".
const MAX_COLLECTIONS = 50;
const select = { id: true, name: true, position: true };
const ordered = [{ position: "asc" }, { createdAt: "asc" }];
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

const withCounts = async (shopId) => {
  const rows = await prisma.shopCollection.findMany({
    where: { shopId },
    orderBy: ordered,
    select: { ...select, _count: { select: { products: true } } },
  });
  return rows.map(({ _count, ...c }) => ({ ...c, productCount: _count.products }));
};

const listCollections = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "product.view");
  return withCounts(shopId);
};

// One new category, from the product form. A name the shop already has returns that one instead.
const createCollection = async (shopId, user, name) => {
  await getShopAccess(shopId, user.id, "product.edit");
  return prisma.$transaction(async (tx) => {
    const existing = await tx.shopCollection.findMany({ where: { shopId }, select });
    const same = existing.find((c) => sameName(c.name, name));
    if (same) return same;
    if (existing.length >= MAX_COLLECTIONS) throw new AppError(400, `A shop can have up to ${MAX_COLLECTIONS} categories`);
    const created = await tx.shopCollection.create({
      data: { shopId, name: name.trim(), position: Math.max(-1, ...existing.map((c) => c.position)) + 1 },
      select,
    });
    await logActivity(tx, { shopId, actor: user, action: "collection.created", entityType: "collection", entityId: created.id, summary: `Added the category ${created.name}` });
    return created;
  });
};

// The whole list from the manage screen, in order: listed ones are renamed and reordered, new ones
// (no id) are added, and any not listed are deleted. Products in a deleted one just leave it.
const saveCollections = async (shopId, user, list) => {
  await getShopAccess(shopId, user.id, "product.edit");
  if (list.length > MAX_COLLECTIONS) throw new AppError(400, `A shop can have up to ${MAX_COLLECTIONS} categories`);
  list.forEach((c, i) => {
    if (list.slice(0, i).some((o) => sameName(o.name, c.name))) throw new AppError(400, `"${c.name.trim()}" is in the list twice`);
  });
  await prisma.$transaction(async (tx) => {
    const existing = await tx.shopCollection.findMany({ where: { shopId }, select });
    const byId = new Map(existing.map((c) => [c.id, c]));
    if (list.some((c) => c.id && !byId.has(c.id))) throw new AppError(400, "One of those categories was removed. Reload and try again.");
    const keep = new Set(list.filter((c) => c.id).map((c) => c.id));
    const removed = existing.filter((c) => !keep.has(c.id));
    if (removed.length) await tx.shopCollection.deleteMany({ where: { id: { in: removed.map((c) => c.id) } } });
    const notes = [];
    for (const [position, c] of list.entries()) {
      const name = c.name.trim();
      if (!c.id) {
        await tx.shopCollection.create({ data: { shopId, name, position } });
        notes.push(`added ${name}`);
        continue;
      }
      const before = byId.get(c.id);
      if (before.name !== name || before.position !== position) await tx.shopCollection.update({ where: { id: c.id }, data: { name, position } });
      if (before.name !== name) notes.push(`renamed ${before.name} to ${name}`);
    }
    notes.push(...removed.map((c) => `removed ${c.name}`));
    if (notes.length) {
      await logActivity(tx, { shopId, actor: user, action: "collection.updated", entityType: "collection", entityId: shopId, summary: `Categories: ${notes.join(", ")}` });
    }
  });
  return withCounts(shopId);
};

// For a product save: every id must be one of this shop's categories.
const assertCollections = async (shopId, ids) => {
  if (!ids?.length) return;
  const found = await prisma.shopCollection.count({ where: { shopId, id: { in: ids } } });
  if (found !== new Set(ids).size) throw new AppError(400, "One of those categories isn't in your shop any more. Choose again.");
};

module.exports = { listCollections, createCollection, saveCollections, assertCollections, MAX_COLLECTIONS };
