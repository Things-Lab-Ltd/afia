const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { distanceMeters } = require("../../utils/geo");
const { watDate, watDateStart, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { notify, shopRecipients } = require("../notifications/notification.service");

// Farther than this from the shop pin (beyond the phone's own accuracy) gets flagged.
const FAR_METRES = 300;

// Location is optional: a phone may refuse it. The owner sees when it's missing.
const locationSchema = z
  .object({
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    accuracyM: z.number().min(0).max(100_000).optional(),
  })
  .refine((l) => (l.lat == null) === (l.lng == null), "Send both lat and lng, or neither");

const shiftsQuerySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

const personSelect = { select: { id: true, name: true, phone: true } };

// Where the person was relative to the shop, and whether it looks off.
const place = (shop, { lat, lng, accuracyM }) => {
  if (lat == null) return { lat: null, lng: null, accuracyM: null, distanceM: null, flag: shop.latitude != null ? "no location" : null };
  const distanceM = shop.latitude != null ? distanceMeters(shop.latitude, shop.longitude, lat, lng) : null;
  const slack = Math.min(Math.round(accuracyM ?? 0), 1000);
  const far = distanceM != null && distanceM > FAR_METRES + slack;
  return {
    lat,
    lng,
    accuracyM: accuracyM == null ? null : Math.round(accuracyM),
    distanceM,
    flag: far ? `${distanceM >= 1000 ? `${(distanceM / 1000).toFixed(1)} km` : `${distanceM} m`} from the shop` : null,
  };
};

const who = (user) => user.name || user.phone;

const clockIn = async (shopId, user, location) => {
  const { shop } = await getShopAccess(shopId, user.id, "shift.clock");
  if (shop.status === "SUSPENDED") throw new AppError(403, "This shop is suspended");
  const open = await prisma.shift.findFirst({ where: { shopId, userId: user.id, clockOutAt: null } });
  if (open) throw new AppError(409, "You're already clocked in. Clock out first.");
  const at = place(shop, location);
  try {
    return await prisma.$transaction(async (tx) => {
      const shift = await tx.shift.create({
        data: {
          shopId,
          userId: user.id,
          clockInLat: at.lat,
          clockInLng: at.lng,
          clockInAccuracyM: at.accuracyM,
          clockInDistanceM: at.distanceM,
        },
      });
      await logActivity(tx, {
        shopId,
        actor: user,
        action: "shift.clockIn",
        entityType: "shift",
        entityId: shift.id,
        summary: `Clocked in${at.flag ? ` (${at.flag})` : ""}`,
      });
      if (at.flag) {
        await notify(tx, {
          userIds: await shopRecipients(tx, shopId, "reports.view", { exclude: [user.id] }),
          shopId,
          type: "shift.flagged",
          title: `${who(user)} clocked in ${at.flag === "no location" ? "without location" : at.flag}`,
          body: `At ${shop.name}. Check with them if this isn't expected.`,
          url: "/dashboard/shifts",
        });
      }
      return shift;
    });
  } catch (err) {
    // The partial unique index: a second tap raced the first.
    if (err.code === "P2002") throw new AppError(409, "You're already clocked in. Clock out first.");
    throw err;
  }
};

const clockOut = async (shopId, user, location) => {
  const { shop } = await getShopAccess(shopId, user.id, "shift.clock");
  const open = await prisma.shift.findFirst({ where: { shopId, userId: user.id, clockOutAt: null } });
  if (!open) throw new AppError(409, "You're not clocked in");
  const at = place(shop, location);
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.shift.updateMany({
      where: { id: open.id, clockOutAt: null },
      data: {
        clockOutAt: new Date(),
        clockOutLat: at.lat,
        clockOutLng: at.lng,
        clockOutAccuracyM: at.accuracyM,
        clockOutDistanceM: at.distanceM,
      },
    });
    if (count === 0) throw new AppError(409, "You're not clocked in");
    const hours = (Date.now() - open.clockInAt.getTime()) / 3_600_000;
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "shift.clockOut",
      entityType: "shift",
      entityId: open.id,
      summary: `Clocked out after ${hours.toFixed(1)} h${at.flag ? ` (${at.flag})` : ""}`,
    });
    return tx.shift.findUnique({ where: { id: open.id } });
  });
};

// Ends someone's open shifts without them, e.g. when their access is suspended.
const closeOpenShifts = (tx, shopId, userId, reason) =>
  tx.shift.updateMany({ where: { shopId, userId, clockOutAt: null }, data: { clockOutAt: new Date(), closedReason: reason } });

const myShift = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "shift.clock");
  return prisma.shift.findFirst({ where: { shopId, userId, clockOutAt: null } });
};

// A day's shifts (Enugu time), plus anyone still clocked in from before.
const listShifts = async (shopId, userId, { date }) => {
  await getShopAccess(shopId, userId, "reports.view");
  const day = date ?? watDate();
  const start = watDateStart(day);
  if (Number.isNaN(start.getTime())) throw new AppError(400, "That isn't a real date");
  const end = new Date(start.getTime() + DAY_MS);
  const shifts = await prisma.shift.findMany({
    where: {
      shopId,
      OR: [{ clockInAt: { gte: start, lt: end } }, { clockInAt: { lt: start }, OR: [{ clockOutAt: null }, { clockOutAt: { gte: start } }] }],
    },
    orderBy: { clockInAt: "asc" },
    include: { user: personSelect },
  });
  return { date: day, farMetres: FAR_METRES, shifts };
};

module.exports = { locationSchema, shiftsQuerySchema, clockIn, clockOut, closeOpenShifts, myShift, listShifts, FAR_METRES };
