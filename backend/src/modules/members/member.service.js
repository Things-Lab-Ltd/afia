const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const bus = require("../realtime/bus");
const { closeOpenShifts } = require("../shifts/shift.service");

const ROLE_LABEL = { MANAGER: "manager", STAFF: "sales staff" };

const memberSelect = {
  id: true,
  name: true,
  phone: true,
  role: true,
  status: true,
  joinedAt: true,
  createdAt: true,
  user: { select: { id: true, name: true } },
};

const listMembers = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "staff.manage");
  return prisma.shopMember.findMany({ where: { shopId }, orderBy: { createdAt: "asc" }, select: memberSelect });
};

const inviteMember = async (shopId, user, { name, phone, role }) => {
  const { shop } = await getShopAccess(shopId, user.id, "staff.manage");
  const owner = await prisma.user.findUnique({ where: { id: shop.ownerId }, select: { phone: true } });
  if (owner.phone === phone) throw new AppError(400, "That's the owner's number");

  const existing = await prisma.shopMember.findUnique({ where: { shopId_phone: { shopId, phone } } });
  if (existing) throw new AppError(409, `${existing.name} is already on this shop's staff list`);

  // Someone who already has an Afia account can start straight away; others are linked when they first log in.
  const account = await prisma.user.findUnique({ where: { phone }, select: { id: true } });
  return prisma.$transaction(async (tx) => {
    const member = await tx.shopMember.create({
      data: {
        shopId,
        name,
        phone,
        role,
        userId: account?.id ?? null,
        status: account ? "ACTIVE" : "INVITED",
        joinedAt: account ? new Date() : null,
        invitedById: user.id,
      },
      select: memberSelect,
    });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "staff.invited",
      entityType: "member",
      entityId: member.id,
      summary: `Added ${name} as ${ROLE_LABEL[role]}`,
    });
    return member;
  });
};

const loadMember = async (shopId, memberId) => {
  const member = await prisma.shopMember.findUnique({ where: { id: memberId } });
  if (!member || member.shopId !== shopId) throw new AppError(404, "Staff member not found");
  return member;
};

const updateMember = async (shopId, memberId, user, data) => {
  await getShopAccess(shopId, user.id, "staff.manage");
  const member = await loadMember(shopId, memberId);

  const next = { ...data };
  // Lifting a suspension on someone who never logged in puts them back to "invited".
  if (data.status === "ACTIVE" && !member.userId) next.status = "INVITED";

  const notes = [];
  if (data.role && data.role !== member.role) notes.push(`role → ${ROLE_LABEL[data.role]}`);
  if (data.name && data.name !== member.name) notes.push(`renamed from ${member.name}`);
  if (data.status === "SUSPENDED" && member.status !== "SUSPENDED") notes.push("access suspended");
  if (data.status === "ACTIVE" && member.status === "SUSPENDED") notes.push("access restored");

  return prisma.$transaction(async (tx) => {
    const updated = await tx.shopMember.update({ where: { id: memberId }, data: next, select: memberSelect });
    if (member.userId && (data.status !== undefined || data.role !== undefined)) {
      // Every API call re-checks access, so this takes effect at once. The event tells their open
      // app to refresh now instead of on the next tap.
      if (data.status === "SUSPENDED") await closeOpenShifts(tx, shopId, member.userId, "access suspended");
      await bus.publish(tx, [member.userId], { type: "access", shopId });
    }
    if (notes.length) {
      await logActivity(tx, {
        shopId,
        actor: user,
        action: data.status === "SUSPENDED" ? "staff.suspended" : "staff.updated",
        entityType: "member",
        entityId: memberId,
        summary: `${updated.name}: ${notes.join(", ")}`,
      });
    }
    return updated;
  });
};

const removeMember = async (shopId, memberId, user) => {
  await getShopAccess(shopId, user.id, "staff.manage");
  const member = await loadMember(shopId, memberId);
  await prisma.$transaction(async (tx) => {
    await tx.shopMember.delete({ where: { id: memberId } });
    if (member.userId) {
      await closeOpenShifts(tx, shopId, member.userId, "removed from staff");
      await bus.publish(tx, [member.userId], { type: "access", shopId });
    }
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "staff.removed",
      entityType: "member",
      entityId: memberId,
      summary: `Removed ${member.name} from staff`,
    });
  });
};

// Called after login: connects invitations sent to this phone number to the account.
const linkInvites = async (user) => {
  // Invites are by phone; an account without one has nothing to link (and must never match phone: null).
  if (!user.phone) return;
  const pending = await prisma.shopMember.findMany({ where: { phone: user.phone, userId: null }, select: { id: true, name: true, status: true } });
  if (!pending.length) return;
  const now = new Date();
  await prisma.$transaction([
    ...pending.map((m) =>
      prisma.shopMember.update({
        where: { id: m.id },
        data: { userId: user.id, ...(m.status === "INVITED" && { status: "ACTIVE", joinedAt: now }) },
      })
    ),
    // So receipts can say "Served by …" even if they never set a name.
    ...(user.name ? [] : [prisma.user.update({ where: { id: user.id }, data: { name: pending[0].name } })]),
  ]);
};

module.exports = { listMembers, inviteMember, updateMember, removeMember, linkInvites };
