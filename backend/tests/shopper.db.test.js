const test = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers");
const prisma = require("../src/config/prismaClient");
const { signAccessToken } = require("../src/modules/auth/token.service");

// Test-only phone range; everything created with these is removed before and after.
const PHONES = { owner: "+2348000099931", buyer: "+2348000099932" };
// A made-up word so only this test's products match.
const WORD = "Zebrawoodx";

const cleanup = async () => {
  const users = await prisma.user.findMany({ where: { phone: { in: Object.values(PHONES) } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const shops = await prisma.shop.findMany({ where: { ownerId: { in: ids } }, select: { id: true } });
  await prisma.$transaction([
    prisma.$executeRaw`SET LOCAL session_replication_role = replica`,
    prisma.activityLog.deleteMany({ where: { OR: [{ shopId: { in: shops.map((s) => s.id) } }, { actorId: { in: ids } }] } }),
  ]);
  await prisma.shop.deleteMany({ where: { id: { in: shops.map((s) => s.id) } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
};

test("shopper search: walk-in and online sellers, filters, sale prices; carts saved to the account", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "SavedCart" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  await cleanup();
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });

  const owner = await prisma.user.create({ data: { phone: PHONES.owner } });
  const buyer = await prisma.user.create({ data: { phone: PHONES.buyer } });
  const call = (user) => async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(user && { Authorization: `Bearer ${signAccessToken(user)}` }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const ownerApi = call(owner);
  const buyerApi = call(buyer);
  const anon = call(null);

  const walkIn = (await ownerApi("POST", "/shops", { name: `${WORD} Walk-in`, phone: "08000099931", latitude: 6.44, longitude: 7.5 })).body.shop;
  const online = (await ownerApi("POST", "/shops", { name: `${WORD} Online`, phone: "08000099931", type: "ONLINE" })).body.shop;
  const add = async (shop, body) => {
    const res = await ownerApi("POST", `/shops/${shop.id}/products`, body);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.product;
  };
  const comb = await add(walkIn, { name: `${WORD} comb`, priceKobo: 150050, quantity: 4 });
  const brush = await add(online, { name: `${WORD} brush`, priceKobo: 990000, quantity: 0 });
  const sandal = await add(online, {
    name: `${WORD} sandal`,
    priceKobo: 1000000,
    variantOptions: [{ name: "Size", values: ["41", "42"] }],
    variants: [
      { name: "41", attributes: { Size: "41" }, quantity: 2 },
      { name: "42", attributes: { Size: "42" }, quantity: 1, priceKobo: 1200000 },
    ],
  });
  await add(walkIn, { name: `${WORD} mirror`, priceMode: "CALL_FOR_PRICE", quantity: 1 });
  // 15% off the comb right now: 150050 × 0.85 = 127542.5, rounded to the kobo like the checkout.
  await prisma.flashSale.create({
    data: { shopId: walkIn.id, name: "Test", percentBps: 1500, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 3_600_000), items: { create: [{ productId: comb.id }] } },
  });

  const search = async (params) => {
    const res = await anon("GET", `/discover/products?${new URLSearchParams(params)}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };

  const all = await search({ q: WORD });
  assert.equal(all.total, 4, "products from both the walk-in shop and the online store");
  assert.deepEqual(new Set(all.shops.map((s) => s.type)), new Set(["PHYSICAL", "ONLINE"]), "shops of both kinds match by name");
  const byId = new Map(all.products.map((p) => [p.id, p]));
  assert.equal(byId.get(comb.id).priceKobo, 127543, "price after the flash sale, exact to the kobo");
  assert.equal(byId.get(comb.id).wasKobo, 150050);
  assert.equal(byId.get(sandal.id).priceKobo, 1000000, "the lowest option price");
  assert.equal(byId.get(sandal.id).priceVaries, true);
  assert.equal(byId.get(sandal.id).hasVariants, true);
  assert.equal(byId.get(brush.id).shop.type, "ONLINE");

  assert.deepEqual((await search({ q: WORD, seller: "online" })).products.map((p) => p.shop.type), ["ONLINE", "ONLINE"]);
  assert.equal((await search({ q: WORD, seller: "physical" })).total, 2);
  assert.ok(!(await search({ q: WORD, inStock: "1" })).products.some((p) => p.id === brush.id), "in stock only");

  const cheap = await search({ q: WORD, maxPrice: "130000" });
  assert.deepEqual(cheap.products.map((p) => p.id), [comb.id], "price filter uses the sale price; ask-for-price items drop out");
  const sorted = await search({ q: WORD, sort: "price_asc" });
  assert.deepEqual(sorted.products.map((p) => p.priceKobo), [127543, 990000, 1000000, null], "cheapest first, ask-for-price last");

  const near = await search({ q: WORD, lat: "6.44", lng: "7.5", radius: "1", sort: "nearest" });
  assert.equal(near.products[0].shop.type, "PHYSICAL");
  assert.equal(near.products[0].distanceM, 0);
  assert.equal(near.products.at(-1).distanceM, null, "online stores come after shops with a distance");
  assert.equal((await search({ q: WORD, lat: "6.6", lng: "7.6", radius: "1" })).total, 2, "far walk-in shops drop out; online stores stay");

  assert.equal((await anon("GET", "/discover/products?q=a")).status, 400);
  assert.equal((await anon("GET", "/discover/products?q=comb&sort=nearest")).status, 400, "nearest needs a location");
  assert.equal((await anon("GET", "/discover/products?q=comb&minPrice=5&maxPrice=1")).status, 400);

  await prisma.shop.update({ where: { id: online.id }, data: { status: "SUSPENDED" } });
  assert.equal((await search({ q: WORD })).total, 2, "suspended shops are hidden");
  await prisma.shop.update({ where: { id: online.id }, data: { status: "UNVERIFIED" } });

  // Carts saved to the account
  assert.equal((await anon("GET", "/me/carts")).status, 401);
  const lines = [{ productId: comb.id, quantity: 2 }];
  assert.equal((await buyerApi("PUT", `/me/carts/${walkIn.id}`, { lines })).status, 204);
  assert.equal((await buyerApi("PUT", `/me/carts/${online.id}`, { lines: [{ productId: sandal.id, variantId: sandal.variants[1].id, quantity: 1 }] })).status, 204);
  let carts = (await buyerApi("GET", "/me/carts")).body.carts;
  assert.equal(carts.length, 2);
  assert.deepEqual(carts.find((c) => c.shop.id === walkIn.id).lines, lines);
  assert.equal(carts.find((c) => c.shop.id === walkIn.id).shop.slug, walkIn.slug);

  assert.equal((await buyerApi("PUT", `/me/carts/${walkIn.id}`, { lines: [{ productId: comb.id, quantity: 0 }] })).status, 400);
  assert.equal((await buyerApi("PUT", `/me/carts/${walkIn.id}`, { lines: [{ productId: comb.id, quantity: 1, price: 1 }] })).status, 400, "no extra fields");
  assert.equal((await buyerApi("PUT", "/me/carts/not-a-shop", { lines })).status, 404);
  assert.equal((await ownerApi("GET", "/me/carts")).body.carts.length, 0, "each person sees only their own carts");

  assert.equal((await buyerApi("PUT", `/me/carts/${walkIn.id}`, { lines: [] })).status, 204, "an empty cart is removed");
  assert.equal((await buyerApi("DELETE", `/me/carts/${online.id}`)).status, 204);
  carts = (await buyerApi("GET", "/me/carts")).body.carts;
  assert.equal(carts.length, 0);
});
