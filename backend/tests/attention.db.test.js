const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const prisma = require("../src/config/prismaClient");
const { startServer } = require("./helpers");
const { signAccessToken } = require("../src/modules/auth/token.service");

// Own phone numbers: test files run in parallel and each cleans up its own users.
const PHONES = { owner: "+2348000099981", staff: "+2348000099982", buyer: "+2348000099983" };
const PIN = { latitude: 6.4584, longitude: 7.5464 };

const cleanup = async () => {
  const ids = (await prisma.user.findMany({ where: { phone: { in: Object.values(PHONES) } }, select: { id: true } })).map((u) => u.id);
  const shopIds = (await prisma.shop.findMany({ where: { ownerId: { in: ids } }, select: { id: true } })).map((s) => s.id);
  await prisma.activityLog.deleteMany({ where: { shopId: { in: shopIds } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.invoice.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.product.deleteMany({ where: { shopId: { in: shopIds } } });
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

const invoice = (shopId, createdById, number, data) =>
  prisma.invoice.create({ data: { shopId, number, subtotalKobo: 1000, totalKobo: 1000, publicToken: crypto.randomBytes(16).toString("hex"), createdById, ...data } });

test("menu badges: counts what's waiting, each only for people who can act on it", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "MarketRequestShop" LIMIT 1`;
  } catch {
    return t.skip("database with migrations not available");
  }
  await cleanup();
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const owner = await prisma.user.create({ data: { phone: PHONES.owner, name: "Ada Obi" } });
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Bayo" } });
  const buyer = await prisma.user.create({ data: { phone: PHONES.buyer, name: "Chika" } });
  const api = client(server, owner);
  const shop = (await api("POST", "/shops", { name: "Zz Badges", phone: "08000099981", type: "PHYSICAL", ...PIN, area: "Ogui" })).body.shop;
  await prisma.shopMember.create({ data: { shopId: shop.id, userId: staff.id, phone: PHONES.staff, name: "Bayo", role: "STAFF", status: "ACTIVE" } });
  const product = await prisma.product.create({ data: { shopId: shop.id, name: "Zz Rice", priceKobo: 1000, quantity: 5 } });

  // Orders: one new (counts), one delivered (doesn't), one online-pay checkout never paid (doesn't).
  await invoice(shop.id, owner.id, 1, { source: "STOREFRONT", fulfillment: "PICKUP", orderStatus: "NEW" });
  await invoice(shop.id, owner.id, 2, { source: "STOREFRONT", fulfillment: "PICKUP", orderStatus: "COMPLETED", status: "PAID", paidKobo: 1000 });
  await invoice(shop.id, owner.id, 3, { source: "STOREFRONT", fulfillment: "PICKUP", orderStatus: "NEW", payOnline: true });
  // A transfer the owner hasn't seen in the bank yet.
  await invoice(shop.id, owner.id, 4, { status: "PAID", paidKobo: 1000, paymentMethod: "TRANSFER" });
  // A question waiting for an answer, and one answered.
  await prisma.productQuestion.create({ data: { shopId: shop.id, productId: product.id, userId: buyer.id, askerName: "Chika", question: "Is it new?" } });
  await prisma.productQuestion.create({ data: { shopId: shop.id, productId: product.id, userId: buyer.id, askerName: "Chika", question: "Is it old stock?", answer: "Yes, last week", answeredAt: new Date() } });

  const mine = (await api("GET", `/shops/${shop.id}/attention`)).body;
  assert.equal(mine.orders, 1, "only open orders that are real sales");
  assert.equal(mine.transfers, 1);
  assert.equal(mine.questions, 1);
  assert.equal(mine.approvals, 0);
  assert.equal(mine.requests, 0);

  // The badge and the list it opens agree.
  const list = (await api("GET", `/shops/${shop.id}/invoices?orders=open`)).body.invoices;
  assert.equal(list.length, mine.orders);

  // Sales staff handle orders, but can't confirm transfers, so they get no count for that.
  const theirs = (await client(server, staff)("GET", `/shops/${shop.id}/attention`)).body;
  assert.equal(theirs.orders, 1);
  assert.equal(theirs.transfers, null);
  assert.equal(theirs.approvals, 0);

  // Someone outside the shop gets nothing.
  assert.equal((await client(server, buyer)("GET", `/shops/${shop.id}/attention`)).status, 404, "outsiders are not told the shop exists");
});
