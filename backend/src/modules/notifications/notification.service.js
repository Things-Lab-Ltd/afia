const prisma = require("../../config/prismaClient");
const { can } = require("../access/permissions");
const bus = require("../realtime/bus");
const push = require("./push.service");
const emailOutbox = require("./email.outbox");
const { markAlerts } = require("../../utils/afterReply");

const PUBLIC_FIELDS = { id: true, shopId: true, type: true, title: true, body: true, url: true, data: true, readAt: true, createdAt: true };

// People in a shop who hold a permission: the owner plus active members whose role allows it.
const shopRecipients = async (db, shopId, permission, { exclude = [] } = {}) => {
  const shop = await db.shop.findUnique({
    where: { id: shopId },
    select: { ownerId: true, members: { where: { status: "ACTIVE", userId: { not: null } }, select: { userId: true, role: true } } },
  });
  if (!shop) return [];
  const ids = [shop.ownerId, ...shop.members.filter((m) => can(m.role, permission)).map((m) => m.userId)];
  return [...new Set(ids)].filter((id) => !exclude.includes(id));
};

// Creates one notification per person inside the caller's transaction, and tells their open apps
// once it commits. Phone pushes are sent right after the reply (afterReply.js); important types are also
// emailed (email.outbox.js), before the reply to this request goes out.
// push: false keeps it in the app (no phone push).
const notify = async (tx, { userIds, shopId = null, type, title, body, url = null, data = null, push: pushIt = true }) => {
  const to = [...new Set(userIds)].filter(Boolean);
  if (!to.length) return [];
  const email = emailOutbox.wantsEmail(type);
  const rows = await tx.notification.createManyAndReturn({
    data: to.map((userId) => ({
      userId,
      shopId,
      type,
      title: title.slice(0, 120),
      body: body.slice(0, 300),
      url,
      data,
      pushState: pushIt && push.enabled() ? "PENDING" : "NONE",
      emailState: email ? "PENDING" : "NONE",
    })),
    select: { ...PUBLIC_FIELDS, userId: true },
  });
  if (email) emailOutbox.markPending();
  // Sent as soon as the reply to this request is out.
  if (email || (pushIt && push.enabled())) markAlerts();
  for (const { userId, ...notification } of rows) {
    await bus.publish(tx, [userId], { type: "notification", notification: { ...notification, data: undefined } });
  }
  return rows;
};

// Tells people's open apps that something changed, without an inbox entry (e.g. "refresh sales").
const signal = (tx, userIds, topic, extra = {}) => bus.publish(tx, userIds, { type: "changed", topic, ...extra });

// Notifications a person gets as a buyer (from shops they follow or asked), not as a seller.
const BUYER_TYPES = ["follow.", "stock.", "question.", "dispute.", "market."];
const buyerOnly = { OR: BUYER_TYPES.map((p) => ({ type: { startsWith: p } })) };

const listNotifications = async (userId, { cursor, limit, unread, scope }) => {
  const rows = await prisma.notification.findMany({
    where: { userId, ...(unread && { readAt: null }), ...(scope === "buyer" && buyerOnly) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    select: PUBLIC_FIELDS,
  });
  const hasMore = rows.length > limit;
  return { notifications: rows.slice(0, limit), nextCursor: hasMore ? rows[limit - 1].id : null };
};

const unreadCount = (userId) => prisma.notification.count({ where: { userId, readAt: null } });

// Marks some (or all) of a person's notifications read. Only ever touches their own.
const markRead = async (userId, { ids, all }) => {
  const where = { userId, readAt: null, ...(!all && { id: { in: ids ?? [] } }) };
  const { count } = await prisma.notification.updateMany({ where, data: { readAt: new Date() } });
  return { marked: count, unread: await unreadCount(userId) };
};

module.exports = { notify, signal, shopRecipients, listNotifications, unreadCount, markRead };
