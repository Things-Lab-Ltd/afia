const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { hashPin, verifyPin, newSecret, sha256 } = require("../../utils/secrets");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { signDeviceAccessToken } = require("../auth/token.service");

const PIN_LIMIT = 5; // wrong tries per person before their PIN locks
const PIN_LOCK_MS = 15 * 60 * 1000;
const DEVICE_LIMIT = 10; // wrong tries on one phone, across everyone
const DEVICE_LOCK_MS = 10 * 60 * 1000;
const MAX_DEVICES = 5;

// Four digits, and not one of the PINs everyone tries first.
const WEAK = new Set(["0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999", "1234", "4321", "0123", "1212", "2580", "1122"]);
const pinSchema = z.object({
  pin: z
    .string()
    .regex(/^\d{4}$/, "Use 4 digits")
    .refine((p) => !WEAK.has(p), "That PIN is too easy to guess. Pick another."),
});
const deviceSchema = z.object({ name: z.string().trim().min(1).max(40).default("Shop phone") });
const unlockSchema = z.object({ userId: z.uuid(), pin: z.string().regex(/^\d{4}$/, "Enter your 4-digit PIN") });

const deviceSelect = { id: true, name: true, lastUsedAt: true, createdAt: true, createdBy: { select: { id: true, name: true } } };

// ---- Owner side: set up and remove shop phones ----

const createDevice = async (shopId, user, { name }) => {
  await getShopAccess(shopId, user.id, "staff.manage");
  const active = await prisma.shopDevice.count({ where: { shopId, revokedAt: null } });
  if (active >= MAX_DEVICES) throw new AppError(409, `A shop can have up to ${MAX_DEVICES} shop phones. Remove one first.`);
  const secret = newSecret();
  const device = await prisma.$transaction(async (tx) => {
    const created = await tx.shopDevice.create({ data: { shopId, name, secretHash: sha256(secret), createdById: user.id }, select: deviceSelect });
    await logActivity(tx, { shopId, actor: user, action: "staff.deviceAdded", entityType: "device", entityId: created.id, summary: `Set up "${name}" as a shop phone` });
    return created;
  });
  return { device, secret };
};

const listDevices = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "staff.manage");
  return prisma.shopDevice.findMany({ where: { shopId, revokedAt: null }, orderBy: { createdAt: "asc" }, select: deviceSelect });
};

// Takes effect on the next request: every request on a shop phone re-checks the device.
const revokeDevice = async (shopId, deviceId, user) => {
  await getShopAccess(shopId, user.id, "staff.manage");
  const device = await prisma.shopDevice.findUnique({ where: { id: deviceId } });
  if (!device || device.shopId !== shopId || device.revokedAt) throw new AppError(404, "Shop phone not found");
  await prisma.$transaction(async (tx) => {
    await tx.shopDevice.update({ where: { id: deviceId }, data: { revokedAt: new Date() } });
    await logActivity(tx, { shopId, actor: user, action: "staff.deviceRemoved", entityType: "device", entityId: deviceId, summary: `Removed shop phone "${device.name}"` });
  });
};

// ---- Each person: their own PIN, set on their own phone ----

const hasPin = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "shop.view");
  return Boolean(await prisma.shopPin.findUnique({ where: { shopId_userId: { shopId, userId } }, select: { userId: true } }));
};

const setPin = async (shopId, user, { pin }) => {
  await getShopAccess(shopId, user.id, "shop.view");
  const pinHash = await hashPin(pin);
  await prisma.shopPin.upsert({
    where: { shopId_userId: { shopId, userId: user.id } },
    create: { shopId, userId: user.id, pinHash },
    update: { pinHash, failedAttempts: 0, lockedUntil: null },
  });
};

const removePin = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "shop.view");
  await prisma.shopPin.deleteMany({ where: { shopId, userId } });
};

// ---- The shop phone itself ----

const deviceFromSecret = async (secret) => {
  if (typeof secret !== "string" || secret.length < 20 || secret.length > 100) return null;
  const device = await prisma.shopDevice.findUnique({ where: { secretHash: sha256(secret) }, include: { shop: { select: { id: true, name: true, ownerId: true, status: true } } } });
  return device && !device.revokedAt ? device : null;
};

// Who can unlock this phone: the owner and active staff who have set a PIN.
const peopleFor = async (shop) => {
  const pins = await prisma.shopPin.findMany({ where: { shopId: shop.id }, select: { user: { select: { id: true, name: true, phone: true } } } });
  const members = await prisma.shopMember.findMany({ where: { shopId: shop.id, status: "ACTIVE", userId: { not: null } }, select: { userId: true, name: true, role: true } });
  const roleOf = new Map(members.map((m) => [m.userId, m]));
  return pins
    .map(({ user }) => {
      if (user.id === shop.ownerId) return { id: user.id, name: user.name || "Owner", role: "OWNER" };
      const m = roleOf.get(user.id);
      return m ? { id: user.id, name: m.name, role: m.role } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
};

const describeDevice = async (secret) => {
  const device = await deviceFromSecret(secret);
  if (!device) throw new AppError(404, "This isn't a shop phone");
  return { device: { id: device.id, name: device.name }, shop: { id: device.shop.id, name: device.shop.name }, people: await peopleFor(device.shop) };
};

const lockedMessage = (until) => {
  const mins = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
  return `Too many wrong PINs. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`;
};

const unlock = async (secret, { userId, pin }) => {
  const device = await deviceFromSecret(secret);
  if (!device) throw new AppError(404, "This isn't a shop phone");
  if (device.lockedUntil && device.lockedUntil > new Date()) throw new AppError(429, lockedMessage(device.lockedUntil));
  const shopId = device.shopId;
  const record = await prisma.shopPin.findUnique({ where: { shopId_userId: { shopId, userId } } });
  if (record?.lockedUntil && record.lockedUntil > new Date()) throw new AppError(429, lockedMessage(record.lockedUntil));

  const ok = await verifyPin(pin, record?.pinHash);
  if (!ok) {
    // Count atomically so parallel guesses can't slip past the limits.
    const [{ failedPins }] = await prisma.$queryRaw`
      UPDATE "ShopDevice" SET "failedPins" = "failedPins" + 1 WHERE id = ${device.id} RETURNING "failedPins"`;
    if (failedPins >= DEVICE_LIMIT) {
      await prisma.shopDevice.update({ where: { id: device.id }, data: { failedPins: 0, lockedUntil: new Date(Date.now() + DEVICE_LOCK_MS) } });
    }
    if (record) {
      const [{ failedAttempts }] = await prisma.$queryRaw`
        UPDATE "ShopPin" SET "failedAttempts" = "failedAttempts" + 1 WHERE "shopId" = ${shopId} AND "userId" = ${userId} RETURNING "failedAttempts"`;
      if (failedAttempts >= PIN_LIMIT) {
        await prisma.shopPin.update({ where: { shopId_userId: { shopId, userId } }, data: { failedAttempts: 0, lockedUntil: new Date(Date.now() + PIN_LOCK_MS) } });
      }
    }
    throw new AppError(401, "Wrong PIN");
  }

  // Right PIN, but they must still have access to this shop (suspended staff can't get in).
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError(401, "Wrong PIN");
  await getShopAccess(shopId, userId, "shop.view").catch(() => {
    throw new AppError(403, "You no longer have access to this shop");
  });
  await prisma.$transaction([
    prisma.shopPin.update({ where: { shopId_userId: { shopId, userId } }, data: { failedAttempts: 0, lockedUntil: null } }),
    prisma.shopDevice.update({ where: { id: device.id }, data: { failedPins: 0, lockedUntil: null, lastUsedAt: new Date() } }),
  ]);
  return {
    accessToken: signDeviceAccessToken(user, device),
    user: { id: user.id, phone: user.phone, name: user.name, role: "USER" },
    device: { id: device.id, name: device.name, shopId },
  };
};

module.exports = {
  pinSchema,
  deviceSchema,
  unlockSchema,
  createDevice,
  listDevices,
  revokeDevice,
  hasPin,
  setPin,
  removePin,
  describeDevice,
  unlock,
};
