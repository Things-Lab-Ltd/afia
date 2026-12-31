const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const bus = require("../realtime/bus");
const { sendMail, mailAvailable } = require("../auth/mail.service");
const { renderEmail } = require("../../services/emailTemplate");
const { appUrl } = require("../../utils/appUrl");
const { closeOpenShifts } = require("../shifts/shift.service");

const ROLE_LABEL = { MANAGER: "manager", STAFF: "sales staff" };

const memberSelect = {
  id: true,
  name: true,
  email: true,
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

// Tells the new staff member which email to log in (or sign up) with. Best effort: the owner can
// also send the invite on WhatsApp, and the invite works without the email.
const sendInviteEmail = async ({ email, name, shopName, role, invitedBy }) => {
  try {
    if (!mailAvailable()) return;
    const url = appUrl(`/login?email=${encodeURIComponent(email)}`);
    const line = `${invitedBy ? `${invitedBy} added you` : "You were added"} to ${shopName} on Afia as ${ROLE_LABEL[role]}.`;
    const how = `Log in with this email (${email}) to start recording sales. New to Afia? Choose "Create an account" and use this same email.`;
    await sendMail({
      to: email,
      subject: `You've been added to ${shopName} on Afia`,
      ...renderEmail({
        preheader: line,
        tag: "Staff invite",
        tone: "brand",
        heading: `Hi ${name}, welcome to ${shopName}`,
        paragraphs: [line, how],
        button: { label: "Open Afia", url },
        reason: "You got this email because a shop on Afia added this address to its staff.",
        text: `${line}\n\n${how}\n\n${url}`,
      }),
    });
  } catch (err) {
    console.error("[mail] staff invite failed:", err.message);
  }
};

const inviteMember = async (shopId, user, { name, email, phone = null, role }) => {
  const { shop } = await getShopAccess(shopId, user.id, "staff.manage");
  const owner = await prisma.user.findUnique({ where: { id: shop.ownerId }, select: { email: true } });
  if (owner.email === email) throw new AppError(400, "That's the owner's email", { email: "That's the owner's email" });

  const existing = await prisma.shopMember.findFirst({ where: { shopId, OR: [{ email }, ...(phone ? [{ phone }] : [])] } });
  if (existing) throw new AppError(409, `${existing.name} is already on this shop's staff list`);

  // Someone who already has an Afia account with this email (confirmed) can start straight away;
  // others are linked when they first log in with it.
  const account = await prisma.user.findFirst({ where: { email, emailVerifiedAt: { not: null } }, select: { id: true } });
  const member = await prisma.$transaction(async (tx) => {
    const created = await tx.shopMember.create({
      data: {
        shopId,
        name,
        email,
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
      entityId: created.id,
      summary: `Added ${name} as ${ROLE_LABEL[role]}`,
    });
    if (account) await bus.publish(tx, [account.id], { type: "access", shopId });
    return created;
  });
  await sendInviteEmail({ email, name, shopName: shop.name, role, invitedBy: user.name });
  return member;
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

// Called after login: connects invitations sent to this person's confirmed email (or, for older
// invites, a phone number proven on the account) to the account.
const linkInvites = async (user) => {
  // Only proven contacts match, and never a null one.
  const match = [...(user.email && user.emailVerifiedAt ? [{ email: user.email }] : []), ...(user.phone ? [{ phone: user.phone }] : [])];
  if (!match.length) return;
  const pending = await prisma.shopMember.findMany({ where: { userId: null, OR: match }, select: { id: true, name: true, status: true } });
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
