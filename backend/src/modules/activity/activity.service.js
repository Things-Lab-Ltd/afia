const prisma = require("../../config/prismaClient");

// Records who did what. Pass a transaction client so the entry commits (or rolls back) with the change.
// actor is a user ({ id, name, phone }) or null for the system.
const logActivity = (db, { shopId = null, actor = null, action, entityType = null, entityId = null, summary, data = null }) =>
  (db ?? prisma).activityLog.create({
    data: {
      shopId,
      actorId: actor?.id ?? null,
      actorName: actor ? actor.name || actor.phone || null : null,
      action,
      entityType,
      entityId,
      summary,
      data,
    },
  });

const listActivity = async (shopId, { cursor, limit = 40, action } = {}) => {
  const rows = await prisma.activityLog.findMany({
    where: { shopId, ...(action && { action: { startsWith: action } }) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
  });
  const hasMore = rows.length > limit;
  return { activity: rows.slice(0, limit), nextCursor: hasMore ? rows[limit - 1].id : null };
};

module.exports = { logActivity, listActivity };
