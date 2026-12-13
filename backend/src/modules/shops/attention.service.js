const prisma = require("../../config/prismaClient");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { openOrdersWhere, UNCONFIRMED_TRANSFER, NOT_ABANDONED } = require("../sales/invoice.service");
const { pendingCount } = require("../approvals/approval.service");

// What's waiting for this person in this shop, for the badges on the menu. Each count only for
// people allowed to act on it (null otherwise), and each uses the same rule as the list it opens.
const attention = async (shopId, userId) => {
  const { role } = await getShopAccess(shopId, userId, "shop.view");
  const when = (perm, query) => (can(role, perm) ? query() : Promise.resolve(null));
  const [orders, approvals, transfers, disputes, questions, requests] = await Promise.all([
    when("order.manage", () => prisma.invoice.count({ where: openOrdersWhere(shopId) })),
    pendingCount(shopId, role, userId),
    when("sale.confirmTransfer", () => prisma.invoice.count({ where: { shopId, ...UNCONFIRMED_TRANSFER, ...NOT_ABANDONED } })),
    // OPEN: the buyer is waiting for the shop's answer.
    when("order.manage", () => prisma.dispute.count({ where: { shopId, status: "OPEN" } })),
    when("question.answer", () => prisma.productQuestion.count({ where: { shopId, answer: null, hiddenAt: null } })),
    // Buyer requests still open that this shop hasn't answered.
    when("question.answer", async () => {
      const [row] = await prisma.$queryRaw`
        SELECT count(*)::int AS n FROM "MarketRequestShop" l
        JOIN "MarketRequest" r ON r.id = l."requestId"
        WHERE l."shopId" = ${shopId} AND r.status = 'OPEN' AND r."expiresAt" > now()
          AND NOT EXISTS (SELECT 1 FROM "MarketResponse" x WHERE x."requestId" = r.id AND x."shopId" = ${shopId})`;
      return row.n;
    }),
  ]);
  return { orders, approvals, transfers, disputes, questions, requests };
};

module.exports = { attention };
