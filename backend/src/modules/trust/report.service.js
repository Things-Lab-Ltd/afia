const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { logActivity } = require("../activity/activity.service");
const { notify } = require("../notifications/notification.service");

// "Report this vendor": signed-in buyers only (a phone behind every report), one open report per
// buyer per shop. Afia reviews them; the shop never sees who reported.
const DAY_MS = 86_400_000;

const reportVendor = async (user, { slug, reason, details }) => {
  await limit(`report:${user.id}`, 5, DAY_MS, "You've sent several reports today. Try again tomorrow.");
  const shop = await prisma.shop.findUnique({ where: { slug: String(slug) }, select: { id: true, name: true, ownerId: true, status: true } });
  if (!shop || shop.status === "SUSPENDED") throw new AppError(404, "Shop not found");
  if (shop.ownerId === user.id) throw new AppError(400, "You can't report your own shop");
  const open = await prisma.vendorReport.findFirst({ where: { shopId: shop.id, userId: user.id, status: "OPEN" }, select: { id: true } });
  if (open) throw new AppError(409, "You've already reported this shop. Afia is looking at it.");
  return prisma.$transaction(async (tx) => {
    const report = await tx.vendorReport.create({ data: { shopId: shop.id, userId: user.id, reason, details: details?.trim() || null }, select: { id: true, createdAt: true } });
    const admins = (await tx.user.findMany({ where: { role: "ADMIN" }, select: { id: true }, take: 50 })).map((u) => u.id);
    await notify(tx, { userIds: admins, type: "admin.report", title: `Report: ${shop.name}`, body: reason.replace(/_/g, " ").toLowerCase(), url: "/admin/trust" });
    return report;
  });
};

const listReports = async ({ status }) => {
  const rows = await prisma.vendorReport.findMany({
    where: { status: status ?? "OPEN" },
    orderBy: { createdAt: "asc" },
    take: 100,
    include: { shop: { select: { id: true, name: true, slug: true, status: true, _count: { select: { reports: true } } } }, user: { select: { name: true, phone: true } } },
  });
  return rows.map(({ shop: { _count, ...shop }, ...r }) => ({ ...r, shop: { ...shop, reportCount: _count.reports } }));
};

const reviewReport = async (admin, id, { status, note }) => {
  const report = await prisma.vendorReport.findUnique({ where: { id } });
  if (!report) throw new AppError(404, "Report not found");
  const updated = await prisma.vendorReport.update({ where: { id }, data: { status, adminNote: note?.trim() || null, reviewedById: admin.id, reviewedAt: new Date() } });
  await logActivity(null, { shopId: report.shopId, actor: admin, action: "admin.report", entityType: "shop", entityId: report.shopId, summary: `Afia ${status === "DISMISSED" ? "dismissed" : "reviewed"} a buyer report (${report.reason.replace(/_/g, " ").toLowerCase()})` });
  return updated;
};

module.exports = { reportVendor, listReports, reviewReport };
