const jwt = require("jsonwebtoken");
const prisma = require("../config/prismaClient");
const { runWith } = require("../utils/requestContext");
const { watDate } = require("../utils/time");

// Active-user counts: the first signed-in request of each Enugu day writes one row per person.
// Remembered in memory so later requests that day cost nothing; never slows or fails a request.
const seenToday = new Set();
let seenDay = "";
const markActive = (userId) => {
  const day = watDate();
  if (day !== seenDay) {
    seenToday.clear();
    seenDay = day;
  }
  if (seenToday.has(userId)) return;
  seenToday.add(userId);
  prisma.userActiveDay.createMany({ data: [{ userId, day: new Date(`${day}T00:00:00Z`) }], skipDuplicates: true }).catch(() => seenToday.delete(userId));
};

// Requires a valid access token: "Authorization: Bearer <token>".
const requireAuth = async (req, res, next) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: "Not authenticated" });

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: "Invalid or expired token" });
  }
  if (payload.type !== "access") return res.status(401).json({ message: "Invalid token" });

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { id: true, phone: true, name: true, role: true, tokenVersion: true },
  });
  if (!user || user.tokenVersion !== payload.tv) {
    return res.status(401).json({ message: "Session ended, please log in again" });
  }

  // Shared shop phone: the device must still be active, and the session is held to its shop.
  let device = null;
  if (payload.dev) {
    device = await prisma.shopDevice.findUnique({ where: { id: payload.dev }, select: { id: true, shopId: true, revokedAt: true } });
    if (!device || device.revokedAt || device.shopId !== payload.shp) {
      return res.status(401).json({ message: "This shop phone was removed. Ask the owner." });
    }
  }

  req.user = user;
  req.device = device;
  if (process.env.NODE_ENV !== "test") markActive(user.id);
  // When this token stops working, in seconds since 1970. Long-lived streams close at this time.
  req.tokenExp = payload.exp;
  runWith({ userId: user.id, device }, next);
};

const requireAdmin = (req, res, next) => {
  if (req.user?.role !== "ADMIN" || req.device) return res.status(403).json({ message: "Admins only" });
  next();
};

// For things that must happen on a person's own phone, not a shared shop phone.
const requirePersonalDevice = (req, res, next) => {
  if (req.device) return res.status(403).json({ message: "Do this on your own phone, not the shop phone" });
  next();
};

module.exports = { requireAuth, requireAdmin, requirePersonalDevice };
