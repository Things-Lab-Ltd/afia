// Phone alerts go out right after the reply that made them, several people at a time.
const webpush = require("web-push");
const keys = webpush.generateVAPIDKeys();
Object.assign(process.env, { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: "mailto:test@afia.test" });

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const prisma = require("../src/config/prismaClient");
const { startServer } = require("./helpers");
const { signAccessToken } = require("../src/modules/auth/token.service");
const { setRunner } = require("../src/utils/afterReply");
const push = require("../src/modules/notifications/push.service");
const { notify } = require("../src/modules/notifications/notification.service");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(20)) if (await ok()) return true;
  return false;
};

test("phone alerts: sent straight after the reply, and a slow phone doesn't hold up the rest", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "PushSubscription" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  const tag = crypto.randomUUID();
  const sent = [];
  const real = webpush.sendNotification;
  webpush.sendNotification = async (sub, payload, options) => {
    if (sub.endpoint.includes("slow")) await wait(1500);
    if (sub.endpoint.includes("gone")) throw Object.assign(new Error("gone"), { statusCode: 410 });
    sent.push({ endpoint: sub.endpoint, title: JSON.parse(payload).title, ttl: options.TTL, at: Date.now() });
  };
  const server = await startServer();
  const mk = (n) => prisma.user.create({ data: { name: `Push ${n}`, email: `push-${n}-${tag}@afia.test` } });
  const [owner, buyer, slow, ...rest] = await Promise.all(["owner", "buyer", "slow", "r1", "r2", "gone"].map(mk));
  t.after(async () => {
    setRunner(null);
    webpush.sendNotification = real;
    await server.close();
    await prisma.shop.deleteMany({ where: { ownerId: owner.id } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `${tag}@afia.test` } } });
  });
  setRunner(async ({ alerts }) => {
    if (alerts) while ((await push.drainOnce()) > 0);
  });
  const device = (user, name) => prisma.pushSubscription.create({ data: { userId: user.id, endpoint: `https://push.test/${name}-${tag}`, p256dh: "x", auth: "y" } });
  await device(owner, "owner");
  const as = (user) => async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(user)}` }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const shop = (await as(owner)("POST", "/shops", { name: "Zz Push Shop", phone: "08000099977", type: "ONLINE" })).body.shop;
  const p = await prisma.product.create({ data: { shopId: shop.id, name: "Wrapper", priceKobo: 300_000, quantity: 5 } });

  // A buyer's question alerts the shop's phone with no timer or bus running: only the reply.
  const asked = await as(buyer)("POST", "/me/questions", { productId: p.id, question: "Is it still there?" });
  assert.equal(asked.status, 201);
  assert.ok(await until(() => sent.some((s) => s.endpoint.includes("owner"))), "sent after the reply");
  assert.equal(sent[0].ttl, 86_400);
  assert.ok(await until(async () => (await prisma.notification.count({ where: { userId: owner.id, pushState: "SENT" } })) === 1));

  // Several at once: the slow phone is first in line, the others don't wait for it.
  sent.length = 0;
  await Promise.all([device(slow, "slow"), device(rest[0], "r1"), device(rest[1], "r2"), device(rest[2], "gone")]);
  await notify(prisma, { userIds: [slow.id, ...rest.map((r) => r.id)], type: "test.many", title: "Hello", body: "Hi" });
  const from = Date.now();
  while ((await push.drainOnce()) > 0);
  const at = (n) => sent.find((s) => s.endpoint.includes(`/${n}-`))?.at - from;
  assert.ok(at("r1") < 1000 && at("r2") < 1000 && at("slow") >= 1400, `r1 ${at("r1")} r2 ${at("r2")} slow ${at("slow")}`);
  assert.equal(await prisma.pushSubscription.count({ where: { userId: rest[2].id } }), 0, "a phone that's gone is forgotten");
});
