const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers");
const prisma = require("../src/config/prismaClient");
const { signAccessToken } = require("../src/modules/auth/token.service");

// Test-only phones; everything created with them is removed before and after.
const PHONES = ["+2348000099981", "+2348000099982"];

const cleanup = async () => {
  const users = await prisma.user.findMany({ where: { phone: { in: PHONES } }, select: { id: true } });
  if (!users.length) return;
  const ids = users.map((u) => u.id);
  const shops = await prisma.shop.findMany({ where: { ownerId: { in: ids } }, select: { id: true } });
  await prisma.$transaction([
    prisma.$executeRaw`SET LOCAL session_replication_role = replica`,
    prisma.activityLog.deleteMany({ where: { OR: [{ shopId: { in: shops.map((s) => s.id) } }, { actorId: { in: ids } }] } }),
  ]);
  await prisma.shop.deleteMany({ where: { id: { in: shops.map((s) => s.id) } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
};

test("a shop's own categories: on products, on the store page, and managed as a list", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    t.skip("database not available");
    return;
  }
  await cleanup();
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });

  const call = async (token, method, path, body) => {
    const res = await fetch(`${server.base}${path}`, {
      method,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { "Content-Type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const [owner, other] = await Promise.all(PHONES.map((phone) => prisma.user.create({ data: { phone } })));
  const [me, them] = [signAccessToken(owner), signAccessToken(other)];
  const shop = (await call(me, "POST", "/api/shops", { name: "Collection Test Shop", phone: "08000099981", type: "ONLINE" })).body.shop;
  const theirShop = (await call(them, "POST", "/api/shops", { name: "Other Test Shop", phone: "08000099982", type: "ONLINE" })).body.shop;
  const base = `/api/shops/${shop.id}`;

  // Made from the product form; the same name (any case) gives back the same one.
  const ankara = (await call(me, "POST", `${base}/collections`, { name: "Ankara" })).body.collection;
  assert.equal((await call(me, "POST", `${base}/collections`, { name: " ankara " })).body.collection.id, ankara.id);
  const lace = (await call(me, "POST", `${base}/collections`, { name: "Lace" })).body.collection;
  const empty = (await call(me, "POST", `${base}/collections`, { name: "Coming soon" })).body.collection;

  // Another shop's category can't be put on this shop's products, and strangers get "not found" for the list.
  const foreign = (await call(them, "POST", `/api/shops/${theirShop.id}/collections`, { name: "Theirs" })).body.collection;
  const bad = await call(me, "POST", `${base}/products`, { name: "Sneaky", priceKobo: 1000, collectionIds: [foreign.id] });
  assert.equal(bad.status, 400);
  assert.equal((await call(them, "GET", `${base}/collections`)).status, 404);

  // One category only: the store page still shows its button.
  const gown = await call(me, "POST", `${base}/products`, { name: "Ankara gown", priceKobo: 1500000, quantity: 2, collectionIds: [ankara.id] });
  assert.equal(gown.status, 201, JSON.stringify(gown.body));
  assert.deepEqual(gown.body.product.collections, [{ id: ankara.id, name: "Ankara" }]);
  let page = (await call(null, "GET", `/api/public/shops/${shop.slug}`)).body.shop;
  assert.deepEqual(page.collections.map((c) => [c.name, c.count]), [["Ankara", 1]]);

  // A product in two; buttons follow the seller's order, empty ones are left out.
  const set = (await call(me, "POST", `${base}/products`, { name: "Lace and ankara set", priceKobo: 2000000, quantity: 1, collectionIds: [lace.id, ankara.id] })).body.product;
  await call(me, "POST", `${base}/products`, { name: "Plain scarf", priceKobo: 300000, quantity: 5 });
  page = (await call(null, "GET", `/api/public/shops/${shop.slug}`)).body.shop;
  assert.deepEqual(page.collections.map((c) => [c.name, c.count]), [["Ankara", 2], ["Lace", 1]]);

  // Tapping a button filters, and search works inside it.
  const names = async (q) => (await call(null, "GET", `/api/public/shops/${shop.slug}/products?${new URLSearchParams(q)}`)).body.products.map((p) => p.name).sort();
  assert.deepEqual(await names({ category: lace.id }), ["Lace and ankara set"]);
  assert.deepEqual(await names({ category: ankara.id }), ["Ankara gown", "Lace and ankara set"]);
  assert.deepEqual(await names({ category: ankara.id, q: "gown" }), ["Ankara gown"]);
  assert.deepEqual(await names({ q: "scarf" }), ["Plain scarf"]);

  // Editing a product's categories replaces them.
  const edited = await call(me, "PATCH", `${base}/products/${set.id}`, { collectionIds: [lace.id] });
  assert.deepEqual(edited.body.product.collections.map((c) => c.name), ["Lace"]);
  assert.deepEqual(await names({ category: ankara.id }), ["Ankara gown"]);

  // The manage screen: reorder, rename, add, and remove (the product stays, just not in it).
  const saved = await call(me, "PUT", `${base}/collections`, {
    collections: [{ id: lace.id, name: "Lace" }, { id: ankara.id, name: "Ankara prints" }, { name: "Sale" }],
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.collections.map((c) => [c.name, c.productCount]), [["Lace", 1], ["Ankara prints", 1], ["Sale", 0]]);
  assert.equal(await prisma.shopCollection.count({ where: { id: empty.id } }), 0);
  page = (await call(null, "GET", `/api/public/shops/${shop.slug}`)).body.shop;
  assert.deepEqual(page.collections.map((c) => c.name), ["Lace", "Ankara prints"]);

  const dup = await call(me, "PUT", `${base}/collections`, { collections: [{ name: "Sale" }, { name: "SALE" }] });
  assert.equal(dup.status, 400);

  // No categories with products left: back to Afia's categories (none set here, so no buttons).
  await call(me, "PUT", `${base}/collections`, { collections: [] });
  page = (await call(null, "GET", `/api/public/shops/${shop.slug}`)).body.shop;
  assert.deepEqual(page.collections, []);
  assert.equal(await prisma.product.count({ where: { shopId: shop.id } }), 3);
});
