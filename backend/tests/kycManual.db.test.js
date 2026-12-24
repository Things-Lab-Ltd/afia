const test = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../src/config/prismaClient");
const { startServer } = require("./helpers");
const { signAccessToken } = require("../src/modules/auth/token.service");

// Own phone numbers: test files run in parallel and each cleans up its own users.
const PHONES = { owner: "+2348000099961", admin: "+2348000099962" };

const cleanup = async () => {
  const users = await prisma.user.findMany({ where: { phone: { in: Object.values(PHONES) } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const shopIds = (await prisma.shop.findMany({ where: { ownerId: { in: ids } }, select: { id: true } })).map((s) => s.id);
  await prisma.activityLog.deleteMany({ where: { shopId: { in: shopIds } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { OR: [{ userId: { in: ids } }, { type: "admin.kyc", title: { contains: "Zz Manual KYC" } }] } });
  await prisma.shopKyc.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
};

const client = (server, user) => async (method, path, body) => {
  const res = await fetch(`${server.base}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(user)}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};

test("no ID-check partner: the seller asks, an admin verifies by hand", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "ShopKyc" LIMIT 1`;
  } catch {
    return t.skip("database with migrations not available");
  }
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const before = process.env.KYC_PROVIDER;
  process.env.KYC_PROVIDER = "manual";
  const server = await startServer();
  t.after(async () => {
    process.env.KYC_PROVIDER = before;
    await server.close();
    await cleanup();
  });

  const owner = await prisma.user.create({ data: { phone: PHONES.owner, name: "Chioma Eze" } });
  const admin = await prisma.user.create({ data: { phone: PHONES.admin, name: "Afia Admin", role: "ADMIN" } });
  const seller = client(server, owner);
  const afia = client(server, admin);
  const shop = (await seller("POST", "/shops", { name: "Zz Manual KYC", phone: "08000099961", type: "ONLINE" })).body.shop;

  const settings = (await seller("GET", `/shops/${shop.id}/payments`)).body;
  assert.equal(settings.idChecks, "manual");

  // The request waits for Afia; only the last 4 digits are kept.
  const asked = await seller("POST", `/shops/${shop.id}/payments/verify`, { kind: "NIN", number: "12345678901", consent: true });
  assert.equal(asked.status, 200);
  assert.deepEqual([asked.body.check.status, asked.body.check.idLast4], ["PENDING", "8901"]);
  assert.equal((await prisma.shop.findUnique({ where: { id: shop.id } })).kycStatus, "PENDING");
  const again = await seller("POST", `/shops/${shop.id}/payments/verify`, { kind: "BVN", number: "12345678901", consent: true });
  assert.equal(again.status, 409);

  // Admins hear about it and see it in their queue, with the owner's contact.
  const ping = await prisma.notification.findFirst({ where: { userId: admin.id, type: "admin.kyc" } });
  assert.match(ping.title, /Zz Manual KYC/);
  const queue = (await afia("GET", "/admin/kyc")).body.shops;
  const row = queue.find((s) => s.id === shop.id);
  assert.equal(row.owner.phone, PHONES.owner);

  // Not before verification: card payments stay off.
  assert.equal((await seller("PATCH", `/shops/${shop.id}/payments/options`, { cardPayments: true })).status === 200, false);

  // Afia verifies: the shop is verified and the owner is told.
  const decided = await afia("POST", `/admin/shops/${shop.id}/kyc`, { status: "VERIFIED" });
  assert.equal(decided.status, 200);
  assert.equal((await prisma.shop.findUnique({ where: { id: shop.id } })).kycStatus, "VERIFIED");
  const check = await prisma.shopKyc.findFirst({ where: { shopId: shop.id } });
  assert.equal(check.status, "VERIFIED");
  const told = await prisma.notification.findFirst({ where: { userId: owner.id, type: "shop.kyc" } });
  assert.equal(told.title, "You're verified");
  assert.equal((await afia("GET", "/admin/kyc")).body.shops.some((s) => s.id === shop.id), false);
});
