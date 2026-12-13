const { Prisma } = require("@prisma/client");

// A shop "really trades" (so a referral or an agent's sign-up earns a reward) once it has at least
// QUALIFY_SALES paid sales on at least QUALIFY_DAYS different Enugu days, and isn't suspended.
// Spread over days so a burst of fake sales on one afternoon doesn't count.
const QUALIFY_SALES = 10;
const QUALIFY_DAYS = 3;

// Of these shops, the ones that qualify now.
const qualifyingShops = async (db, shopIds) => {
  if (!shopIds.length) return new Set();
  const rows = await db.$queryRaw`
    SELECT i."shopId"
    FROM "Invoice" i JOIN "Shop" s ON s.id = i."shopId" AND s.status <> 'SUSPENDED'
    WHERE i."shopId" IN (${Prisma.join(shopIds)}) AND i.status = 'PAID'
    GROUP BY i."shopId"
    HAVING count(*) >= ${QUALIFY_SALES} AND count(DISTINCT (i."paidAt" + interval '1 hour')::date) >= ${QUALIFY_DAYS}`;
  return new Set(rows.map((r) => r.shopId));
};

module.exports = { qualifyingShops, QUALIFY_SALES, QUALIFY_DAYS };
