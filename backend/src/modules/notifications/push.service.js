// Loaded when first used, so starting the server stays quick.
const webpush = () => require("web-push");
const prisma = require("../../config/prismaClient");

// Web Push with VAPID keys. Generate once: npx web-push generate-vapid-keys
// Without all three settings, push is off and notifications live in the in-app inbox only.
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || "";
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || "";
// A contact for push services if something goes wrong: "mailto:ops@yourdomain" or an https URL.
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "";

const MAX_DEVICES_PER_USER = 10;
const MAX_ATTEMPTS = 3;
const MAX_DEVICE_FAILURES = 5;
const BATCH = 50;
// People sent to at the same time, so one slow phone doesn't hold up everyone after it.
const AT_ONCE = 8;

let configured = null;
const enabled = () => {
  if (configured === null) {
    configured = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);
    if (configured) webpush().setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  }
  return configured;
};

const publicKey = () => (enabled() ? VAPID_PUBLIC_KEY : null);

// Saves this device for the user. A device that was signed in as someone else moves to this user.
const subscribe = async (userId, { endpoint, keys }, userAgent) => {
  const sub = await prisma.pushSubscription.upsert({
    where: { endpoint },
    update: { userId, p256dh: keys.p256dh, auth: keys.auth, userAgent, failures: 0, lastUsedAt: new Date() },
    create: { userId, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent },
    select: { id: true },
  });
  // Keep the newest few devices per person.
  const extra = await prisma.pushSubscription.findMany({
    where: { userId },
    orderBy: { lastUsedAt: "desc" },
    skip: MAX_DEVICES_PER_USER,
    select: { id: true },
  });
  if (extra.length) await prisma.pushSubscription.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
  return sub;
};

const unsubscribe = (userId, endpoint) => prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });

// Claims a batch with a 2-minute lease. SKIP LOCKED means several API servers can run this at
// once without sending the same push twice; a server that dies mid-send lets the lease lapse.
const claimBatch = () => prisma.$queryRaw`
  UPDATE "Notification"
  SET "pushAttempts" = "pushAttempts" + 1, "pushNextAt" = now() + interval '2 minutes'
  WHERE id IN (
    SELECT id FROM "Notification"
    WHERE "pushState" = 'PENDING'
      AND ("pushNextAt" IS NULL OR "pushNextAt" <= now())
      AND "createdAt" > now() - interval '1 day'
    ORDER BY "createdAt"
    LIMIT ${BATCH}
    FOR UPDATE SKIP LOCKED
  )
  RETURNING id, "userId", "shopId", type, title, body, url, "pushAttempts"`;

const sendToDevice = async (sub, payload) => {
  try {
    await webpush().sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
      // A phone that's off or out of data gets it when it's back, up to a day later.
      TTL: 24 * 60 * 60,
      urgency: "high",
      timeout: 10_000,
    });
    await prisma.pushSubscription.update({ where: { id: sub.id }, data: { failures: 0, lastUsedAt: new Date() } });
    return true;
  } catch (err) {
    // 404/410: the browser dropped this subscription for good.
    if (err.statusCode === 404 || err.statusCode === 410 || sub.failures + 1 >= MAX_DEVICE_FAILURES) {
      await prisma.pushSubscription.deleteMany({ where: { id: sub.id } });
    } else {
      await prisma.pushSubscription.updateMany({ where: { id: sub.id }, data: { failures: { increment: 1 } } });
    }
    return false;
  }
};

// A shop's alert opens in that shop: an owner looking at another branch would otherwise land on the wrong one.
const withShop = (url, shopId) => (shopId && url.startsWith("/dashboard") ? `${url}${url.includes("?") ? "&" : "?"}shop=${encodeURIComponent(shopId)}` : url);

// Sends one batch. Returns how many notifications it handled, so callers can loop while busy.
const drainOnce = async () => {
  if (!enabled()) return 0;
  const batch = await claimBatch();
  if (!batch.length) return 0;

  const userIds = [...new Set(batch.map((n) => n.userId))];
  const subs = await prisma.pushSubscription.findMany({ where: { userId: { in: userIds } } });
  const byUser = new Map();
  for (const s of subs) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);

  const send = async (n) => {
    const devices = byUser.get(n.userId) ?? [];
    if (!devices.length) {
      await prisma.notification.update({ where: { id: n.id }, data: { pushState: "NONE", pushNextAt: null } });
      return;
    }
    const payload = JSON.stringify({ id: n.id, type: n.type, title: n.title, body: n.body, url: withShop(n.url ?? "/dashboard", n.shopId) });
    const results = await Promise.all(devices.map((d) => sendToDevice(d, payload)));
    if (results.some(Boolean)) {
      await prisma.notification.update({ where: { id: n.id }, data: { pushState: "SENT", pushNextAt: null } });
    } else if (n.pushAttempts >= MAX_ATTEMPTS) {
      await prisma.notification.update({ where: { id: n.id }, data: { pushState: "FAILED", pushNextAt: null } });
    } else {
      await prisma.notification.update({
        where: { id: n.id },
        data: { pushNextAt: new Date(Date.now() + 30_000 * n.pushAttempts) },
      });
    }
  };
  const queue = [...batch];
  const line = async () => {
    // One that fails (say, deleted meanwhile) mustn't stop the rest; its lease lapses and it's tried again.
    for (let n = queue.shift(); n; n = queue.shift()) await send(n).catch((err) => console.error(`push ${n.id}:`, err.message));
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, batch.length) }, line));
  return batch.length;
};

module.exports = { withShop, enabled, publicKey, subscribe, unsubscribe, drainOnce };
