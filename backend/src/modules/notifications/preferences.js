const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { MAX_PRICE_KOBO } = require("../products/product.schemas");

const DEFAULTS = { saleMode: "EVERY", saleMinKobo: null, eveningHour: 20, approvals: true, report: "OFF", reportHour: 20 };

const preferenceSchema = z
  .object({
    saleMode: z.enum(["EVERY", "OVER_AMOUNT", "HOURLY", "EVENING", "OFF"]),
    saleMinKobo: z.number().int().positive().max(MAX_PRICE_KOBO).nullable().optional(),
    eveningHour: z.number().int().min(17).max(23).default(20),
    approvals: z.boolean().default(true),
    // Owner report to send on WhatsApp (owners and managers).
    report: z.enum(["OFF", "DAILY", "WEEKLY"]).default("OFF"),
    reportHour: z.number().int().min(6).max(23).default(20),
  })
  .refine((p) => p.saleMode !== "OVER_AMOUNT" || p.saleMinKobo, { message: "Enter the amount", path: ["saleMinKobo"] })
  .transform((p) => ({ ...p, saleMinKobo: p.saleMode === "OVER_AMOUNT" ? p.saleMinKobo : null }));

// Settings for these people in this shop, with defaults for anyone who never changed them.
const preferencesFor = async (db, shopId, userIds) => {
  const rows = await db.notificationPreference.findMany({ where: { shopId, userId: { in: userIds } } });
  const byUser = new Map(rows.map((r) => [r.userId, r]));
  return new Map(userIds.map((id) => [id, byUser.get(id) ?? { ...DEFAULTS, userId: id, shopId }]));
};

const getMyPreferences = async (shopId, userId) => {
  const { role } = await getShopAccess(shopId, userId, "shop.view");
  const pref = (await preferencesFor(prisma, shopId, [userId])).get(userId);
  return {
    saleMode: pref.saleMode,
    saleMinKobo: pref.saleMinKobo == null ? null : Number(pref.saleMinKobo),
    eveningHour: pref.eveningHour,
    approvals: pref.approvals,
    report: pref.report,
    reportHour: pref.reportHour,
    receivesReport: can(role, "reports.view"),
    // What this person can be told about here; the app hides the rest.
    receivesSales: can(role, "sale.viewAll"),
    receivesApprovals: can(role, "approvals.decide"),
  };
};

const setMyPreferences = async (shopId, userId, data) => {
  const { role } = await getShopAccess(shopId, userId, "shop.view");
  if (!can(role, "sale.viewAll") && !can(role, "approvals.decide")) {
    throw new AppError(403, "There are no shop alerts to set for your role");
  }
  if (!can(role, "reports.view")) data = { ...data, report: "OFF" };
  await prisma.notificationPreference.upsert({
    where: { userId_shopId: { userId, shopId } },
    create: { userId, shopId, ...data },
    update: data,
  });
  return getMyPreferences(shopId, userId);
};

module.exports = { preferenceSchema, preferencesFor, getMyPreferences, setMyPreferences, DEFAULTS };
