const prisma = require("../../config/prismaClient");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { normalizeDesign } = require("./design");

const getDesign = async (shopId, userId) => {
  const { shop } = await getShopAccess(shopId, userId, "shop.edit");
  return normalizeDesign(shop.design, shop.type);
};

// Body already passed designSchema. Featured items must be this shop's own products.
const setDesign = async (shopId, user, design) => {
  const { shop } = await getShopAccess(shopId, user.id, "shop.edit");
  const ids = [...new Set(design.featured.productIds)];
  const owned = ids.length ? await prisma.product.findMany({ where: { shopId, id: { in: ids } }, select: { id: true } }) : [];
  const ownedIds = new Set(owned.map((p) => p.id));
  const clean = normalizeDesign({ ...design, featured: { ...design.featured, productIds: ids.filter((id) => ownedIds.has(id)) } }, shop.type);
  await prisma.$transaction(async (tx) => {
    await tx.shop.update({ where: { id: shopId }, data: { design: clean } });
    await logActivity(tx, { shopId, actor: user, action: "shop.design", entityType: "shop", entityId: shopId, summary: "Store design updated" });
  });
  return clean;
};

module.exports = { getDesign, setDesign };
