const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { naira } = require("../../utils/money");
const { appUrl } = require("../../utils/appUrl");
const { requestOtp, verifyOtp } = require("../auth/otp.service");
const { sendSms } = require("../auth/sms.service");
const { createShop } = require("../shops/shop.service");
const { checkNewName } = require("../shops/subdomain.service");
const { logActivity } = require("../activity/activity.service");
const { notify } = require("../notifications/notification.service");
const { qualifyingShops } = require("./qualify");

// Field agents (item 45): Afia staff or partners who sign traders up in the markets. The trader's
// own phone gets a code and the agent types it in: that is the trader agreeing, and proves the
// number is theirs. The shop is the trader's (they log in with their number); it remembers the
// agent, who earns a commission once it trades for real (see qualify.js).

const requireAgent = async (userId) => {
  const agent = await prisma.agent.findUnique({ where: { userId } });
  if (!agent || !agent.active) throw new AppError(403, "This is for Afia field agents");
  return agent;
};

const startOnboarding = async (agentUser, { ownerPhone }) => {
  await requireAgent(agentUser.id);
  await limit(`agent:otp:${agentUser.id}`, 40, 3_600_000, "Too many codes this hour");
  if (ownerPhone === agentUser.phone) throw new AppError(400, "Use the trader's own phone number");
  await requestOtp(ownerPhone);
  return { sent: true };
};

const onboard = async (agentUser, { ownerPhone, code, ownerName, shop: shopData }) => {
  const agent = await requireAgent(agentUser.id);
  if (ownerPhone === agentUser.phone) throw new AppError(400, "Use the trader's own phone number");
  // A taken username must fail before the trader's code is used up, so they don't need a new one.
  if (shopData.username) {
    const { available, reason } = await checkNewName(agentUser.id, shopData.username);
    if (!available) throw new AppError(409, reason, { username: reason }, "USERNAME_TAKEN");
  }
  await verifyOtp(ownerPhone, code);
  const owner = await prisma.user.upsert({ where: { phone: ownerPhone }, update: {}, create: { phone: ownerPhone, name: ownerName } });
  if (!owner.name && ownerName) await prisma.user.update({ where: { id: owner.id }, data: { name: ownerName } });
  const shop = await createShop(owner, { ...shopData, inviteCode: undefined });
  await prisma.shop.update({ where: { id: shop.id }, data: { agentId: agent.userId } });
  await logActivity(null, {
    shopId: shop.id,
    actor: agentUser,
    action: "shop.agentOnboarded",
    entityType: "shop",
    entityId: shop.id,
    summary: `Set up with Afia agent ${agentUser.name || agentUser.phone}`,
  });
  await sendSms(ownerPhone, `Your shop "${shop.name}" is on Afia. Log in with this number at ${appUrl("/login")} to add products and sell.`).catch((err) =>
    console.error("agent welcome sms:", err.message)
  );
  return { shop: { id: shop.id, name: shop.name, slug: shop.slug } };
};

const shopRow = (s, earned) => ({
  id: s.id,
  name: s.name,
  slug: s.slug,
  area: s.area,
  status: s.status,
  latitude: s.latitude,
  longitude: s.longitude,
  createdAt: s.createdAt,
  sales: s._count.invoices,
  commission: earned.get(s.id) ?? null,
});

const agentShops = (agentId) =>
  prisma.shop.findMany({
    where: { agentId },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { id: true, name: true, slug: true, area: true, status: true, latitude: true, longitude: true, createdAt: true, _count: { select: { invoices: { where: { status: "PAID" } } } } },
  });

const commissionView = (c) => ({ amountKobo: Number(c.amountKobo), status: c.status, earnedAt: c.earnedAt, paidAt: c.paidAt });

const summarize = async (agent) => {
  const [shops, commissions] = await Promise.all([agentShops(agent.userId), prisma.agentCommission.findMany({ where: { agentId: agent.userId } })]);
  const earned = new Map(commissions.map((c) => [c.shopId, commissionView(c)]));
  const sum = (status) => commissions.filter((c) => !status || c.status === status).reduce((n, c) => n + Number(c.amountKobo), 0);
  const byArea = new Map();
  for (const s of shops) byArea.set(s.area || "No area", (byArea.get(s.area || "No area") ?? 0) + 1);
  return {
    agent: { area: agent.area, commissionKobo: Number(agent.commissionKobo), active: agent.active },
    totals: { shops: shops.length, qualified: commissions.length, earnedKobo: sum(), paidKobo: sum("PAID"), owedKobo: sum("EARNED") },
    areas: [...byArea].map(([area, count]) => ({ area, count })).sort((a, b) => b.count - a.count),
    shops: shops.map((s) => shopRow(s, earned)),
  };
};

const me = async (user) => {
  const agent = await prisma.agent.findUnique({ where: { userId: user.id } });
  if (!agent) return { isAgent: false };
  return { isAgent: true, ...(await summarize(agent)) };
};

// Worker: agents' shops that now trade for real earn the agent's commission (once per shop).
const runCommissions = async () => {
  const shops = await prisma.shop.findMany({ where: { agentId: { not: null }, agentCommission: null }, select: { id: true, name: true, agentId: true }, take: 1000 });
  if (!shops.length) return;
  const ok = await qualifyingShops(prisma, shops.map((s) => s.id));
  for (const s of shops.filter((x) => ok.has(x.id))) {
    const agent = await prisma.agent.findUnique({ where: { userId: s.agentId } });
    if (!agent) continue;
    await prisma.$transaction(async (tx) => {
      try {
        await tx.agentCommission.create({ data: { agentId: agent.userId, shopId: s.id, amountKobo: agent.commissionKobo } });
      } catch (err) {
        if (err.code === "P2002") return;
        throw err;
      }
      await notify(tx, {
        userIds: [agent.userId],
        type: "agent.commission",
        title: "Commission earned",
        body: `${s.name} is trading. You earned ${naira(agent.commissionKobo)}.`,
        url: "/agent",
      });
    });
  }
};

// Admin.
const adminList = async () => {
  const agents = await prisma.agent.findMany({ orderBy: { createdAt: "desc" }, include: { user: { select: { id: true, name: true, phone: true } } } });
  const [shopCounts, comm] = await Promise.all([
    prisma.shop.groupBy({ by: ["agentId"], where: { agentId: { in: agents.map((a) => a.userId) } }, _count: true }),
    prisma.agentCommission.groupBy({ by: ["agentId", "status"], _sum: { amountKobo: true }, _count: true }),
  ]);
  const shopsBy = new Map(shopCounts.map((r) => [r.agentId, r._count]));
  return agents.map((a) => {
    const mine = comm.filter((c) => c.agentId === a.userId);
    const of = (st) => mine.filter((c) => c.status === st).reduce((n, c) => n + Number(c._sum.amountKobo ?? 0), 0);
    return {
      userId: a.userId,
      name: a.user.name,
      phone: a.user.phone,
      area: a.area,
      active: a.active,
      commissionKobo: Number(a.commissionKobo),
      shops: shopsBy.get(a.userId) ?? 0,
      qualified: mine.reduce((n, c) => n + c._count, 0),
      owedKobo: of("EARNED"),
      paidKobo: of("PAID"),
    };
  });
};

const adminSave = async (admin, { phone, name, commissionKobo, area, active }) => {
  const user = await prisma.user.upsert({ where: { phone }, update: name ? { name } : {}, create: { phone, name: name || null } });
  await prisma.agent.upsert({
    where: { userId: user.id },
    create: { userId: user.id, commissionKobo, area: area || null, active: active ?? true, createdById: admin.id },
    update: { commissionKobo, area: area || null, ...(active !== undefined && { active }) },
  });
  return adminList();
};

const adminGet = async (userId) => {
  const agent = await prisma.agent.findUnique({ where: { userId }, include: { user: { select: { name: true, phone: true } } } });
  if (!agent) throw new AppError(404, "Agent not found");
  return { name: agent.user.name, phone: agent.user.phone, ...(await summarize(agent)) };
};

// Marks the agent's earned commissions paid (after paying them outside Afia).
const adminPay = async (admin, userId) => {
  const { count } = await prisma.agentCommission.updateMany({ where: { agentId: userId, status: "EARNED" }, data: { status: "PAID", paidAt: new Date(), paidById: admin.id } });
  return { paid: count };
};

// Shops per area: all of them and the ones agents signed up, for planning where to send agents.
const adminCoverage = async () => {
  const rows = await prisma.$queryRaw`
    SELECT COALESCE(NULLIF(s.area, ''), 'No area') AS area, count(*)::int AS shops, count(s."agentId")::int AS "byAgents",
           count(*) FILTER (WHERE s.status <> 'SUSPENDED' AND EXISTS (SELECT 1 FROM "Invoice" i WHERE i."shopId" = s.id AND i.status = 'PAID' AND i."paidAt" > now() - interval '30 days'))::int AS active
    FROM "Shop" s WHERE s.type = 'PHYSICAL'
    GROUP BY 1 ORDER BY shops DESC LIMIT 200`;
  return rows;
};

module.exports = { requireAgent, startOnboarding, onboard, me, runCommissions, adminList, adminSave, adminGet, adminPay, adminCoverage };
