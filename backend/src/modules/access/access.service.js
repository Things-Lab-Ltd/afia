const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { can, DEVICE_DENIED } = require("./permissions");
const { current } = require("../../utils/requestContext");

// Loads a shop with the caller's role in it, and checks one permission.
// No access at all is a 404 (not 403) so shop ids can't be probed.
const getShopAccess = async (shopId, userId, permission = "shop.view") => {
  const { device } = current();
  // A shop phone session reaches its own shop only, and never the settings that control access.
  if (device && device.shopId !== shopId) throw new AppError(404, "Shop not found");
  if (device && DEVICE_DENIED.includes(permission)) throw new AppError(403, "Do this on your own phone, not the shop phone");
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    include: { members: { where: { userId }, select: { id: true, role: true, status: true } } },
  });
  if (!shop) throw new AppError(404, "Shop not found");

  let role = null;
  if (shop.ownerId === userId) role = "OWNER";
  else if (shop.members[0]?.status === "ACTIVE") role = shop.members[0].role;
  if (!role) throw new AppError(404, "Shop not found");

  if (!can(role, permission)) throw new AppError(403, "You don't have permission to do this. Ask the shop owner.");
  const { members, ...rest } = shop;
  return { shop: rest, role, memberId: members[0]?.id ?? null };
};

// Owner-only shortcut used by older code paths.
const getOwnedShop = async (shopId, userId) => (await getShopAccess(shopId, userId, "shop.edit")).shop;

module.exports = { getShopAccess, getOwnedShop };
