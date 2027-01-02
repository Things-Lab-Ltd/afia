const test = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../src/config/prismaClient");
const app = require("../src/app");
const { signAccessToken } = require("../src/modules/auth/token.service");

const PHONES = { a: "+2348000099921", b: "+2348000099922", c: "+2348000099923" };

const cleanup = async () => {
  const users = await prisma.user.findMany({ where: { phone: { in: Object.values(PHONES) } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const shops = await prisma.shop.findMany({ where: { ownerId: { in: ids } }, select: { id: true } });
  const shopIds = shops.map((s) => s.id);
  await prisma.activityLog.deleteMany({ where: { shopId: { in: shopIds } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.invoice.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.offer.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.stockAlert.deleteMany({ where: { userId: { in: ids } } });
  await prisma.product.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
};

const startServer = () =>
  new Promise((resolve) => {
    const server = app.listen(0, () => resolve({ base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) }));
  });

const client = (server, user) => async (method, path, body) => {
  const res = await fetch(`${server.base}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(user && { Authorization: `Bearer ${signAccessToken(user)}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};

module.exports = { PHONES, cleanup, startServer, client };

test("phase 3: storefront subdomains", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "RetiredSubdomain" LIMIT 1`;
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
  const a = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada" } });
  const b = await prisma.user.create({ data: { phone: PHONES.b, name: "Bayo" } });
  const apiA = client(server, a);
  const apiB = client(server, b);
  const pub = client(server, null);

  // New shops get a link from their name; a clash gets a number.
  const s1 = (await apiA("POST", "/shops", { name: "Zz Test Fabrics", phone: "08000099921", type: "ONLINE" })).body.shop;
  const s2 = (await apiB("POST", "/shops", { name: "Zz Test Fabrics", phone: "08000099922", type: "ONLINE" })).body.shop;
  assert.equal(s1.subdomain, "zz-test-fabrics");
  assert.equal(s2.subdomain, "zz-test-fabrics-2");

  // Bad, reserved and taken names.
  assert.equal((await apiA("PUT", `/shops/${s1.id}/subdomain`, { name: "a" })).status, 400);
  assert.equal((await apiA("PUT", `/shops/${s1.id}/subdomain`, { name: "xn--evil" })).status, 400);
  assert.equal((await apiA("PUT", `/shops/${s1.id}/subdomain`, { name: "admin" })).status, 409);
  assert.equal((await apiA("PUT", `/shops/${s1.id}/subdomain`, { name: "zz-test-fabrics-2" })).status, 409);
  const check = (await apiA("GET", `/shops/${s1.id}/subdomain/check?name=admin`)).body;
  assert.deepEqual([check.available, check.reason], [false, "That username is reserved"]);
  assert.equal((await apiB("PUT", `/shops/${s1.id}/subdomain`, { name: "zz-mine" })).status, 404, "only the owner");

  // Rename: the old link stops opening the shop at once, and no other shop can grab the old name.
  assert.equal((await apiA("PUT", `/shops/${s1.id}/subdomain`, { name: "ZZ-Ada-Fabrics" })).body.subdomain, "zz-ada-fabrics");
  assert.equal((await pub("GET", "/public/shops/by-subdomain/zz-test-fabrics")).status, 404, "old link no longer opens");
  assert.equal((await pub("GET", "/public/shops/by-subdomain/zz-ada-fabrics")).body.slug, s1.slug);
  // s2 changing here is its first change, so only the "recently used" rule stops it.
  const grab = await apiB("PUT", `/shops/${s2.id}/subdomain`, { name: "zz-test-fabrics" });
  assert.equal(grab.status, 409);
  assert.match(grab.body.message, /recently/);

  // One change per 30 days: the next one waits, and the check says until when.
  const again = await apiA("PUT", `/shops/${s1.id}/subdomain`, { name: "zz-test-fabrics" });
  assert.equal(again.status, 429);
  assert.equal(again.body.code, "USERNAME_CHANGE_LIMIT");
  assert.ok((await apiA("GET", `/shops/${s1.id}/subdomain/check?name=zz-other`)).body.changeableAt);
  // After the wait, the same shop can take its old name back.
  await prisma.shop.update({ where: { id: s1.id }, data: { subdomainChangedAt: new Date(Date.now() - 31 * 86_400_000) } });
  assert.equal((await apiA("PUT", `/shops/${s1.id}/subdomain`, { name: "zz-test-fabrics" })).status, 200);

  // Picking a username when creating the shop: must be free; the form can check first.
  assert.deepEqual(
    [(await apiB("GET", "/shops/username/check?name=zz-ada-fabrics")).body.available, (await apiB("GET", "/shops/username/check?name=zz-brand-new")).body.available],
    [false, true],
    "zz-ada-fabrics is held for s1 for a while"
  );
  const taken = await apiB("POST", "/shops", { name: "Zz Other", phone: "08000099923", type: "ONLINE", username: "zz-test-fabrics" });
  assert.deepEqual([taken.status, taken.body.code], [409, "USERNAME_TAKEN"]);
  const s3 = (await apiB("POST", "/shops", { name: "Zz Other", phone: "08000099923", type: "ONLINE", username: "Zz-Brand-New" })).body.shop;
  assert.equal(s3.subdomain, "zz-brand-new");

  // Lookup; suspended shops disappear.
  assert.equal((await pub("GET", "/public/shops/by-subdomain/zz-test-fabrics")).body.slug, s1.slug);
  assert.equal((await pub("GET", "/public/shops/by-subdomain/nope-nope-zz")).status, 404);
  await prisma.shop.update({ where: { id: s1.id }, data: { status: "SUSPENDED" } });
  assert.equal((await pub("GET", "/public/shops/by-subdomain/zz-test-fabrics")).status, 404);
  assert.equal((await pub("GET", `/public/shops/${s2.slug}`)).body.shop.subdomain, "zz-test-fabrics-2");
});

test("phase 3: store design and paged storefront products", async (t) => {
  try {
    await prisma.$queryRaw`SELECT "design" FROM "Shop" LIMIT 1`;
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
  const a = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada" } });
  const b = await prisma.user.create({ data: { phone: PHONES.b, name: "Bayo" } });
  const apiA = client(server, a);
  const apiB = client(server, b);
  const pub = client(server, null);
  const shop = (await apiA("POST", "/shops", { name: "Zz Design Shop", phone: "08000099923", type: "ONLINE" })).body.shop;
  const other = (await apiB("POST", "/shops", { name: "Zz Other Shop", phone: "08000099924", type: "ONLINE" })).body.shop;
  const cat = await prisma.category.findFirst({ select: { id: true } });
  const ids = [];
  for (let i = 0; i < 30; i += 1) {
    const p = await prisma.product.create({
      data: { shopId: shop.id, name: i === 7 ? "Ankara special" : `Item ${i}`, priceKobo: 1000 + i, quantity: 3, categoryId: i < 5 ? cat?.id : null, createdAt: new Date(Date.now() - i * 1000) },
    });
    ids.push(p.id);
  }
  const foreign = await prisma.product.create({ data: { shopId: other.id, name: "Not yours", priceKobo: 1, quantity: 1 } });

  // Defaults; online shops never get location/hours.
  const d0 = (await apiA("GET", `/shops/${shop.id}/design`)).body.design;
  assert.equal(d0.theme, "market");
  assert.ok(!d0.sections.some((s) => s.type === "location"));
  assert.equal((await apiB("GET", `/shops/${shop.id}/design`)).status, 404);

  // Save: unknown keys refused; another shop's product dropped from featured.
  assert.equal((await apiA("PUT", `/shops/${shop.id}/design`, { ...d0, html: "<b>" })).status, 400);
  const savedRes = (await apiA("PUT", `/shops/${shop.id}/design`, {
    ...d0,
    theme: "night",
    accent: "purple",
    featured: { title: "Hot now", productIds: [ids[3], foreign.id, ids[1]] },
    announcement: { text: "Free delivery in Enugu" },
  }));
  const saved = savedRes.body.design ?? savedRes.body;
  assert.deepEqual(saved?.featured?.productIds, [ids[3], ids[1]], JSON.stringify(saved));

  // Public: first page, featured in order, categories; deactivated items vanish from featured.
  await prisma.product.update({ where: { id: ids[1] }, data: { isActive: false } });
  const s = (await pub("GET", `/public/shops/${shop.slug}`)).body.shop;
  assert.equal(s.design.theme, "night");
  assert.equal(s.productCount, 29);
  assert.equal(s.products.length, 24);
  assert.deepEqual(s.featured.map((p) => p.id), [ids[3]]);
  assert.equal(s.design.featured.productIds.length, 1);
  if (cat) assert.equal(s.collections[0].count, 4, "one of the five was taken off sale");
  assert.equal(s.products[0].costKobo, undefined);

  // Next page carries on with no repeats or gaps.
  const p2 = (await pub("GET", `/public/shops/${shop.slug}/products?cursor=${s.nextCursor}`)).body;
  assert.equal(p2.products.length, 5);
  assert.equal(p2.nextCursor, null);
  assert.equal(new Set([...s.products, ...p2.products].map((p) => p.id)).size, 29);
  assert.equal((await pub("GET", `/public/shops/${shop.slug}/products?q=ankara`)).body.products[0].id, ids[7]);
  if (cat) assert.equal((await pub("GET", `/public/shops/${shop.slug}/products?category=${cat.id}`)).body.products.length, 4);
  assert.equal((await pub("GET", `/public/shops/${shop.slug}/products?cursor=garbage`)).status, 400);
});

test("phase 3: storefront orders", async (t) => {
  try {
    await prisma.$queryRaw`SELECT "orderStatus" FROM "Invoice" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada" } });
  const staffUser = await prisma.user.create({ data: { phone: PHONES.c, name: "Chidi" } });
  const apiA = client(server, owner);
  const apiS = client(server, staffUser);
  const pub = client(server, null);
  const shop = (await apiA("POST", "/shops", { name: "Zz Order Shop", phone: "08000099925", type: "ONLINE" })).body.shop;
  await prisma.shopMember.create({ data: { shopId: shop.id, userId: staffUser.id, phone: PHONES.c, name: "Chidi", role: "STAFF", status: "ACTIVE" } });
  const rice = await prisma.product.create({ data: { shopId: shop.id, name: "Rice", priceKobo: 100_000, costKobo: 70_000, quantity: 5 } });
  const ask = await prisma.product.create({ data: { shopId: shop.id, name: "Gold chain", priceKobo: null, priceMode: "CALL_FOR_PRICE", quantity: 5 } });

  // Delivery areas: only the owner sets them; buyers see them on the store.
  assert.equal((await apiS("PUT", `/shops/${shop.id}/ordering`, { acceptsOrders: true, zones: [] })).status, 403);
  const ordering = (await apiA("PUT", `/shops/${shop.id}/ordering`, { acceptsOrders: true, zones: [{ name: "Independence Layout", feeKobo: 150_000 }, { name: "Trans-Ekulu", feeKobo: 200_000 }] })).body;
  assert.equal(ordering.zones.length, 2);
  const zoneId = ordering.zones[0].id;
  // Changing a fee keeps the area's id, so a buyer mid-checkout isn't broken.
  const again = (await apiA("PUT", `/shops/${shop.id}/ordering`, { acceptsOrders: true, zones: [{ name: "Independence Layout", feeKobo: 120_000 }] })).body;
  assert.deepEqual([again.zones.length, again.zones[0].id, again.zones[0].feeKobo], [1, zoneId, 120_000]);
  assert.equal((await pub("GET", `/public/shops/${shop.slug}`)).body.shop.ordering.zones[0].name, "Independence Layout");

  const base = { items: [{ productId: rice.id, quantity: 2 }], buyer: { name: "Ngozi", phone: "0803 555 0101" }, fulfillment: "DELIVERY", zoneId, address: "12 Chime Avenue" };
  // Bad requests.
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, clientRef: crypto.randomUUID(), items: [{ productId: rice.id, quantity: 2, unitPriceKobo: 1 }] })).status, 400, "no client prices");
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, clientRef: crypto.randomUUID(), fulfillment: "PICKUP" })).status, 400, "online shops deliver");
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, clientRef: crypto.randomUUID(), zoneId: undefined })).status, 400, "must pick an area");
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, clientRef: crypto.randomUUID(), items: [{ productId: rice.id, quantity: 6 }] })).status, 409);
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, clientRef: crypto.randomUUID(), items: [{ productId: ask.id, quantity: 1 }] })).status, 400);

  // Order: priced on the server; sent twice → one order.
  const clientRef = crypto.randomUUID();
  const [o1, o2] = await Promise.all([pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, clientRef }), pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, clientRef })]);
  assert.deepEqual([o1.status, o2.status], [201, 201]);
  assert.equal(o1.body.order.publicToken, o2.body.order.publicToken);
  assert.equal(o1.body.order.totalKobo, 2 * 100_000 + 120_000);
  const inv = await prisma.invoice.findFirst({ where: { shopId: shop.id, source: "STOREFRONT" }, include: { items: true } });
  assert.equal(await prisma.invoice.count({ where: { shopId: shop.id } }), 1);
  assert.deepEqual([inv.orderStatus, inv.deliveryZone, inv.createdById, inv.status], ["NEW", "Independence Layout", null, "UNPAID"]);
  assert.equal((await prisma.product.findUnique({ where: { id: rice.id } })).quantity, 5, "stock goes when paid");
  assert.equal(await prisma.notification.count({ where: { userId: { in: [owner.id, staffUser.id] }, type: "order.placed" } }), 2);
  // A buyer can't rename the shop's existing customer.
  await prisma.customer.update({ where: { id: inv.customerId }, data: { name: "Mrs Ngozi Eze" } });
  await pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, clientRef: crypto.randomUUID(), buyer: { name: "Someone else", phone: "08035550101" } });
  assert.equal((await prisma.customer.findUnique({ where: { id: inv.customerId } })).name, "Mrs Ngozi Eze");

  // Staff see every order (not just their own sales) and move it forward only.
  const list = (await apiS("GET", `/shops/${shop.id}/invoices?orders=open`)).body.invoices;
  assert.equal(list.length, 2);
  assert.equal((await apiS("GET", `/shops/${shop.id}/invoices/${inv.id}`)).status, 200);
  assert.equal((await apiS("GET", `/shops/${shop.id}/invoices/${inv.id}`)).body.invoice.items[0].costKobo, undefined);
  assert.equal((await apiS("POST", `/shops/${shop.id}/orders/${inv.id}/status`, { status: "READY_FOR_PICKUP" })).status, 400);
  assert.equal((await apiS("POST", `/shops/${shop.id}/orders/${inv.id}/status`, { status: "CONFIRMED" })).body.invoice.orderStatus, "CONFIRMED");
  assert.equal((await apiS("POST", `/shops/${shop.id}/orders/${inv.id}/status`, { status: "CONFIRMED" })).status, 409);
  await apiS("POST", `/shops/${shop.id}/orders/${inv.id}/status`, { status: "ON_THE_WAY" });
  // Paid on delivery: stock goes out now.
  assert.equal((await apiS("POST", `/shops/${shop.id}/invoices/${inv.id}/pay`, { method: "CASH" })).status, 200);
  assert.equal((await prisma.product.findUnique({ where: { id: rice.id } })).quantity, 3);
  await apiS("POST", `/shops/${shop.id}/orders/${inv.id}/status`, { status: "COMPLETED" });
  assert.equal((await apiS("GET", `/shops/${shop.id}/invoices?orders=open`)).body.invoices.length, 1);
  assert.equal((await apiS("GET", `/shops/${shop.id}/invoices?orders=done`)).body.invoices.length, 1);

  // Too many open orders from one phone; orders switched off.
  for (let i = 0; i < 4; i += 1) await pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, items: [{ productId: rice.id, quantity: 1 }], clientRef: crypto.randomUUID() });
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, items: [{ productId: rice.id, quantity: 1 }], clientRef: crypto.randomUUID() })).status, 429);
  await apiA("PUT", `/shops/${shop.id}/ordering`, { acceptsOrders: false, zones: [] });
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/orders`, { ...base, buyer: { name: "Obi", phone: "08035550199" }, zoneId: undefined, clientRef: crypto.randomUUID() })).status, 400);
});

test("phase 3: a shared order link hides the buyer's address and note", async (t) => {
  try {
    await prisma.$queryRaw`SELECT "orderStatus" FROM "Invoice" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada" } });
  const shop = (await client(server, owner)("POST", "/shops", { name: "Zz Link Shop", phone: "08000099926", type: "ONLINE" })).body.shop;
  const rice = await prisma.product.create({ data: { shopId: shop.id, name: "Rice", priceKobo: 100_000, quantity: 5 } });
  const pub = client(server, null);
  const order = (await pub("POST", `/public/shops/${shop.slug}/orders`, {
    items: [{ productId: rice.id, quantity: 1 }],
    buyer: { name: "Ngozi", phone: "08035550101" },
    fulfillment: "DELIVERY",
    address: "12 Chime Avenue, flat 3",
    note: "Gate code 1234",
    clientRef: crypto.randomUUID(),
  })).body.order;
  assert.equal(order.totalKobo, 100_000, "no areas set: fee agreed with the seller");
  const doc = (await pub("GET", `/public/documents/${order.publicToken}`)).body;
  const text = JSON.stringify(doc);
  assert.ok(!text.includes("Chime") && !text.includes("1234") && !text.includes("clientRef"));
  assert.equal((doc.document ?? doc.invoice ?? doc).orderStatus, "NEW");
});

test("phase 3: flash sales, codes, bundles and offers", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "DiscountCode" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada" } });
  const staffUser = await prisma.user.create({ data: { phone: PHONES.c, name: "Chidi" } });
  const apiA = client(server, owner);
  const apiS = client(server, staffUser);
  const pub = client(server, null);
  const shop = (await apiA("POST", "/shops", { name: "Zz Promo Shop", phone: "08000099927", type: "ONLINE" })).body.shop;
  await prisma.shopMember.create({ data: { shopId: shop.id, userId: staffUser.id, phone: PHONES.c, name: "Chidi", role: "STAFF", status: "ACTIVE" } });
  const mk = (name, priceKobo, extra = {}) => prisma.product.create({ data: { shopId: shop.id, name, priceKobo, quantity: 50, ...extra } });
  const shoe = await mk("Shoe", 1_000_000, { minPriceKobo: 900_000 });
  const bag = await mk("Bag", 500_000);
  const belt = await mk("Belt", 200_000, { negotiable: true });
  const buyer = { name: "Ngozi", phone: "08035550111" };
  const order = (body) => pub("POST", `/public/shops/${shop.slug}/orders`, { buyer, fulfillment: "DELIVERY", address: "12 Chime Avenue", clientRef: crypto.randomUUID(), ...body });

  // Flash sale: 20% off shoes, in the app and on the store. Staff aren't flagged for "below lowest price".
  assert.equal((await apiS("POST", `/shops/${shop.id}/flash-sales`, { name: "Staff sale", percentBps: 2000, startsAt: new Date(), endsAt: new Date(Date.now() + 3_600_000), productIds: [shoe.id] })).status, 403);
  const flash = await apiA("POST", `/shops/${shop.id}/flash-sales`, { name: "Friday", percentBps: 2000, startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 3_600_000), productIds: [shoe.id] });
  assert.equal(flash.status, 201);
  const pos = await apiS("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: shoe.id, quantity: 1 }], paid: { method: "CASH" } });
  assert.equal(pos.status, 201, JSON.stringify(pos.body));
  assert.equal(pos.body.invoice.totalKobo, 800_000);
  const store = (await pub("GET", `/public/shops/${shop.slug}`)).body.shop;
  assert.deepEqual(store.products.find((p) => p.id === shoe.id).sale.percentBps, 2000);
  assert.equal((await order({ items: [{ productId: shoe.id, quantity: 1 }] })).body.order.totalKobo, 800_000);

  // Codes: 10% over ₦5,000, single use; the last use can't be taken twice.
  assert.equal((await apiA("POST", `/shops/${shop.id}/discount-codes`, { code: "save10", kind: "PERCENT", percentBps: 1000, minSubtotalKobo: 500_000, maxUses: 1 })).body.code.code, "SAVE10");
  assert.equal((await apiA("POST", `/shops/${shop.id}/discount-codes`, { code: "SAVE10", kind: "AMOUNT", amountKobo: 1 })).status, 409);
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/discounts/check`, { code: "save10" })).body.discount.percentBps, 1000);
  assert.equal((await pub("POST", `/public/shops/${shop.slug}/discounts/check`, { code: "NOPE1" })).status, 404);
  assert.equal((await order({ items: [{ productId: belt.id, quantity: 1 }], discountCode: "SAVE10" })).status, 400, "under the minimum");
  const [r1, r2] = await Promise.all([
    order({ items: [{ productId: bag.id, quantity: 2 }], discountCode: "SAVE10" }),
    order({ items: [{ productId: bag.id, quantity: 2 }], discountCode: "SAVE10", buyer: { name: "Obi", phone: "08035550112" } }),
  ]);
  const ok = [r1, r2].filter((r) => r.status === 201);
  assert.equal(ok.length, 1, "only one order gets the last use");
  assert.equal(ok[0].body.order.discountKobo, 100_000);
  assert.equal(ok[0].body.order.totalKobo, 900_000);
  assert.equal((await prisma.discountCode.findFirst({ where: { shopId: shop.id } })).usedCount, 1);

  // Bundle: shoe (flash ₦8,000) + bag ₦5,000 = ₦13,000 separately, bundle ₦11,000.
  assert.equal((await apiA("POST", `/shops/${shop.id}/bundles`, { name: "Too dear", priceKobo: 1_400_000, items: [{ productId: shoe.id, quantity: 1 }, { productId: bag.id, quantity: 1 }] })).status, 400);
  const bundle = (await apiA("POST", `/shops/${shop.id}/bundles`, { name: "Shoe + bag", priceKobo: 1_100_000, items: [{ productId: shoe.id, quantity: 1 }, { productId: bag.id, quantity: 1 }] })).body.bundle;
  const pb = (await pub("GET", `/public/shops/${shop.slug}`)).body.shop.bundles;
  assert.deepEqual([pb[0].priceKobo, pb[0].separateKobo], [1_100_000, 1_300_000]);
  const bo = (await order({ items: [{ bundleId: bundle.id, quantity: 2 }], buyer: { name: "Ify", phone: "08035550113" } })).body.order;
  assert.deepEqual([bo.totalKobo, bo.discountKobo, bo.items.length], [2_200_000, 400_000, 2]);

  // Offers: only on negotiable items; owner counters; buyer buys once at that price.
  assert.equal((await pub("POST", `/public/products/${shoe.id}/offers`, { quantity: 1, amountKobo: 500_000, buyer })).status, 400);
  const offer = (await pub("POST", `/public/products/${belt.id}/offers`, { quantity: 2, amountKobo: 120_000, buyer, message: "Last price?" })).body.offer;
  assert.equal(offer.status, "PENDING");
  const offerRow = await prisma.offer.findUnique({ where: { token: offer.token } });
  assert.equal((await apiS("POST", `/shops/${shop.id}/offers/${offerRow.id}/decide`, { accept: true })).status, 403);
  assert.equal((await apiA("POST", `/shops/${shop.id}/offers/${offerRow.id}/decide`, { accept: true, counterKobo: 150_000 })).body.offer.status, "ACCEPTED");
  assert.equal((await apiA("POST", `/shops/${shop.id}/offers/${offerRow.id}/decide`, { accept: false })).status, 409);
  assert.equal((await pub("GET", `/public/offers/${offer.token}`)).body.offer.amountKobo, 150_000);
  assert.equal((await order({ items: [{ productId: belt.id, quantity: 3, offerToken: offer.token }] })).status, 400, "wrong quantity");
  const bought = await order({ items: [{ productId: belt.id, quantity: 2, offerToken: offer.token }], buyer: { name: "Kelechi", phone: "08035550114" } });
  assert.equal(bought.body.order.totalKobo, 300_000);
  assert.equal((await order({ items: [{ productId: belt.id, quantity: 2, offerToken: offer.token }], buyer: { name: "Kelechi", phone: "08035550114" } })).status, 400, "used once");
  assert.equal((await pub("GET", `/public/offers/${offer.token}`)).body.offer.status, "USED");
});

test("phase 3: buyer accounts — saved shops, wishlist, history, follower alerts", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "SavedShop" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  await prisma.fanout.updateMany({ where: { doneAt: null }, data: { doneAt: new Date() } });
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada" } });
  const buyerUser = await prisma.user.create({ data: { phone: PHONES.b, name: "Bayo" } });
  const other = await prisma.user.create({ data: { phone: PHONES.c, name: "Chidi" } });
  const apiA = client(server, owner);
  const apiB = client(server, buyerUser);
  const apiC = client(server, other);
  const pub = client(server, null);
  const shop = (await apiA("POST", "/shops", { name: "Zz Buyer Shop", phone: "08000099926", type: "ONLINE" })).body.shop;
  const p = await prisma.product.create({ data: { shopId: shop.id, name: "Wrapper", priceKobo: 300_000, quantity: 5 } });

  assert.equal((await pub("GET", "/me/saved")).status, 401);
  assert.deepEqual((await apiB("PUT", `/me/saved-shops/${shop.id}`, { follow: true })).body.saved, { shopId: shop.id, follow: true });
  assert.equal((await apiB("PUT", `/me/saved-shops/${crypto.randomUUID()}`, {})).status, 404);
  assert.equal((await apiC("PUT", `/me/saved-shops/${shop.id}`, {})).body.saved.follow, false, "saved, not following");
  assert.equal((await apiB("PUT", `/me/wishlist/${p.id}`)).status, 204);
  assert.equal((await apiB("PUT", `/me/wishlist/${p.id}`)).status, 204, "adding twice is fine");
  const saved = (await apiB("GET", "/me/saved")).body;
  assert.deepEqual(saved, { shops: [{ id: shop.id, follow: true }], products: [p.id] });
  assert.equal((await apiB("GET", "/me/wishlist")).body.items[0].product.priceKobo, 300_000);

  // History: orders placed with the buyer's phone, and nobody else's.
  const placed = await pub("POST", `/public/shops/${shop.slug}/orders`, {
    items: [{ productId: p.id, quantity: 1 }],
    buyer: { name: "Bayo", phone: "08000099922" },
    fulfillment: "DELIVERY",
    address: "4 Ogui Road",
    clientRef: crypto.randomUUID(),
  });
  assert.equal(placed.status, 201);
  const hist = (await apiB("GET", "/me/orders")).body;
  assert.equal(hist.orders.length, 1);
  assert.equal(hist.orders[0].shop.slug, shop.slug);
  assert.equal(hist.orders[0].itemCount, 1);
  assert.equal(hist.orders[0].publicToken, placed.body.order.publicToken);
  assert.equal((await apiC("GET", "/me/orders")).body.orders.length, 0);
  assert.equal((await apiB("GET", "/me/orders?cursor=nonsense")).status, 400);

  // Phone codes are off: a buyer can type in a contact phone with no code, but it never shows
  // receipts (anyone could type a stranger's number). Their CONFIRMED email does.
  const typed = await apiC("PATCH", "/auth/me", { contactPhone: "0800 009 9922" });
  assert.equal(typed.body.user.contactPhone, PHONES.b);
  assert.equal((await apiC("GET", "/me/orders")).body.orders.length, 0, "a typed phone shows nothing");
  assert.equal((await apiC("PATCH", "/auth/me", { contactPhone: "123" })).status, 400);
  // Anyone can change their own name; extra spaces are tidied and the phone number is left alone.
  const renamed = await apiC("PATCH", "/auth/me", { name: "  Chidi   Ọkafọ " });
  assert.equal(renamed.body.user.name, "Chidi Ọkafọ");
  assert.equal(renamed.body.user.contactPhone, PHONES.b);
  for (const name of ["", " a ", "12345", "x".repeat(81)]) assert.equal((await apiC("PATCH", "/auth/me", { name })).status, 400, name);
  // The buyer gets an email when they order, and when the shop moves the order on.
  const sent = [];
  const log = console.log;
  console.log = (...a) => (String(a[0]).startsWith("[email]") ? sent.push(String(a[0])) : log(...a));
  const byEmail = await pub("POST", `/public/shops/${shop.slug}/orders`, {
    items: [{ productId: p.id, quantity: 1 }],
    buyer: { name: "Chidi", phone: "08000099924", email: "P3-Chidi@afia.test" },
    fulfillment: "DELIVERY",
    address: "9 Zik Avenue",
    clientRef: crypto.randomUUID(),
  });
  assert.equal(byEmail.status, 201, JSON.stringify(byEmail.body));
  const byEmailId = (await prisma.invoice.findFirst({ where: { publicToken: byEmail.body.order.publicToken } })).id;
  await apiA("POST", `/shops/${shop.id}/orders/${byEmailId}/status`, { status: "CONFIRMED" });
  console.log = log;
  assert.ok(sent.some((m) => m.startsWith("[email] to p3-chidi@afia.test: Your order from")), sent.join("\n"));
  assert.ok(sent.some((m) => m.startsWith("[email] to p3-chidi@afia.test:") && m.includes("confirmed your order")), sent.join("\n"));
  await prisma.user.update({ where: { id: other.id }, data: { email: "p3-chidi@afia.test" } });
  assert.equal((await apiC("GET", "/me/orders")).body.orders.length, 0, "an unconfirmed email shows nothing");
  await prisma.user.update({ where: { id: other.id }, data: { emailVerifiedAt: new Date() } });
  const mineByEmail = (await apiC("GET", "/me/orders")).body.orders;
  assert.deepEqual(mineByEmail.map((o) => o.publicToken), [byEmail.body.order.publicToken]);
  // A sale the seller records with the customer's email shows up for them too, and the shop remembers it.
  const inShop = await apiA("POST", `/shops/${shop.id}/invoices`, {
    customer: { name: "Chidi", email: " P3-Chidi@Afia.test " },
    items: [{ description: "Gele", unitPriceKobo: 150_000, quantity: 1 }],
    paid: { method: "CASH" },
  });
  assert.equal(inShop.status, 201, JSON.stringify(inShop.body));
  assert.equal(inShop.body.invoice.customerEmail, "p3-chidi@afia.test");
  assert.equal((await apiC("GET", "/me/orders")).body.orders[0].publicToken, inShop.body.invoice.publicToken);
  const known = (await apiA("GET", `/shops/${shop.id}/customers?q=p3-chidi`)).body.customers;
  assert.deepEqual(known.map((c) => c.email), ["p3-chidi@afia.test"]);
  assert.equal((await apiA("POST", `/shops/${shop.id}/invoices`, { customer: { name: "X", email: "not-an-email" }, items: [{ description: "Gele", unitPriceKobo: 1000, quantity: 1 }] })).status, 400);
  assert.equal((await apiC("PATCH", "/auth/me", { contactPhone: "" })).body.user.contactPhone, null, "empty clears it");

  // A flash sale reaches followers only, once a day.
  const sale = { name: "Weekend", percentBps: 1500, startsAt: new Date(), endsAt: new Date(Date.now() + 3_600_000), productIds: [p.id] };
  assert.equal((await apiA("POST", `/shops/${shop.id}/flash-sales`, sale)).status, 201);
  assert.equal((await apiA("POST", `/shops/${shop.id}/flash-sales`, { ...sale, name: "Again" })).status, 201);
  assert.equal(await prisma.fanout.count({ where: { shopId: shop.id } }), 1);
  const { runFanoutOnce } = require("../src/modules/buyers/fanout");
  while ((await runFanoutOnce()) > 0);
  const notes = await prisma.notification.findMany({ where: { type: "follow.flash", userId: { in: [buyerUser.id, other.id] } } });
  assert.deepEqual(notes.map((n) => n.userId), [buyerUser.id]);
  assert.match(notes[0].title, /15% off/);

  assert.equal((await apiB("DELETE", `/me/wishlist/${p.id}`)).status, 204);
  assert.equal((await apiB("DELETE", `/me/saved-shops/${shop.id}`)).status, 204);
  assert.deepEqual((await apiB("GET", "/me/saved")).body, { shops: [], products: [] });
});

test("phase 3: a shop sees how many follow it, and is told at most once a day", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "ShopFollowLog" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  const extras = [];
  t.after(async () => {
    await server.close();
    await cleanup();
    await prisma.user.deleteMany({ where: { id: { in: extras } } });
  });
  const { runFollowerNews } = require("../src/modules/buyers/followers.service");
  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada" } });
  const bayo = await prisma.user.create({ data: { phone: PHONES.b, name: "Bayo" } });
  const chidi = await prisma.user.create({ data: { phone: PHONES.c, name: "Chidi" } });
  const [apiA, apiB, apiC] = [owner, bayo, chidi].map((u) => client(server, u));
  const pub = client(server, null);
  const shop = (await apiA("POST", "/shops", { name: "Zz Followed Shop", phone: "08000099926", type: "ONLINE" })).body.shop;
  const seen = async () => (await apiA("GET", `/shops/${shop.id}/followers`)).body;
  const news = () => prisma.notification.findMany({ where: { shopId: shop.id, type: "shop.followers" }, orderBy: { createdAt: "asc" } });
  const follow = (api, on = true) => api("PUT", `/me/saved-shops/${shop.id}`, { follow: on });

  assert.deepEqual(await seen(), { total: 0, newThisWeek: 0, nextMessageAt: null });
  assert.equal((await apiB("GET", `/shops/${shop.id}/followers`)).status, 404, "only the shop's own people");
  // The owner following their own shop isn't a follower; saving without following isn't either.
  await follow(apiA);
  await apiC("PUT", `/me/saved-shops/${shop.id}`, {});
  assert.equal((await seen()).total, 0);
  assert.equal((await news()).length, 0);

  // The first is told at once, in the app only, without a name.
  await follow(apiB);
  let sent = await news();
  assert.deepEqual(sent.map((n) => [n.userId, n.title, n.pushState, n.emailState]), [[owner.id, "Your shop has its first follower", "NONE", "NONE"]]);
  assert.ok(!sent[0].body.includes("Bayo"));
  // Stopping (or removing the shop) and following again: same person, no second notice.
  await follow(apiB, false);
  assert.equal((await seen()).total, 0);
  await apiB("DELETE", `/me/saved-shops/${shop.id}`);
  await follow(apiB);
  // Someone new the same day waits.
  await follow(apiC);
  await runFollowerNews();
  assert.deepEqual([(await news()).length, (await seen()).total, (await seen()).newThisWeek], [1, 2, 2]);
  // A day later: one notice, only for the new one, even if two servers look at once.
  await prisma.shopFollowLog.updateMany({ where: { shopId: shop.id, userId: bayo.id }, data: { toldAt: new Date(Date.now() - 25 * 3_600_000), firstAt: new Date(Date.now() - 8 * 86_400_000) } });
  await Promise.all([runFollowerNews(), runFollowerNews()]);
  sent = await news();
  assert.deepEqual([sent.length, sent[1].title], [2, "1 new follower"]);
  assert.match(sent[1].body, /You have 2 followers now/);
  assert.equal((await seen()).newThisWeek, 1);

  // A flash sale reaches them straight away, and the shop sees when it can tell them again.
  const p = await prisma.product.create({ data: { shopId: shop.id, name: "Wrapper", priceKobo: 300_000, quantity: 5 } });
  await prisma.fanout.updateMany({ where: { doneAt: null }, data: { doneAt: new Date() } });
  assert.equal((await apiA("POST", `/shops/${shop.id}/flash-sales`, { name: "Now", percentBps: 1000, startsAt: new Date(), endsAt: new Date(Date.now() + 3_600_000), productIds: [p.id] })).status, 201);
  assert.equal(await prisma.notification.count({ where: { type: "follow.flash", userId: { in: [bayo.id, chidi.id] } } }), 2);
  assert.ok(new Date((await seen()).nextMessageAt) > new Date());

  // The store page shows the count from 10.
  assert.equal((await pub("GET", `/public/shops/${shop.slug}`)).body.shop.followers, null);
  for (let i = 0; i < 8; i++) {
    const u = await prisma.user.create({ data: { name: `Fan ${i}`, email: `p3-fan${i}-${crypto.randomUUID()}@afia.test` } });
    extras.push(u.id);
    await follow(client(server, u));
  }
  assert.equal((await pub("GET", `/public/shops/${shop.slug}`)).body.shop.followers, 10);
});

test("phase 3: back-in-stock alerts and product questions", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "StockAlert" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada" } });
  const buyerUser = await prisma.user.create({ data: { phone: PHONES.b, name: "Bayo Okafor" } });
  const staffUser = await prisma.user.create({ data: { phone: PHONES.c, name: "Chidi" } });
  const apiA = client(server, owner);
  const apiB = client(server, buyerUser);
  const apiS = client(server, staffUser);
  const pub = client(server, null);
  const shop = (await apiA("POST", "/shops", { name: "Zz Alert Shop", phone: "08000099925", type: "ONLINE" })).body.shop;
  await prisma.shopMember.create({ data: { shopId: shop.id, userId: staffUser.id, phone: PHONES.c, name: "Chidi", role: "STAFF", status: "ACTIVE" } });
  const gone = await prisma.product.create({ data: { shopId: shop.id, name: "Ankara", priceKobo: 100_000, quantity: 0 } });
  const shirt = await prisma.product.create({
    data: { shopId: shop.id, name: "Shirt", priceKobo: 200_000, quantity: 3, variants: { create: [{ name: "M", quantity: 3, position: 0 }, { name: "L", quantity: 0, position: 1 }] } },
    include: { variants: true },
  });
  const large = shirt.variants.find((v) => v.name === "L");
  const medium = shirt.variants.find((v) => v.name === "M");
  const { runStockAlertsOnce } = require("../src/modules/buyers/stockAlert.service");
  const drain = async () => {
    while ((await runStockAlertsOnce()) > 0);
  };
  const alerts = () => prisma.notification.findMany({ where: { userId: buyerUser.id, type: "stock.back" }, orderBy: { createdAt: "asc" } });

  // Watch: only sold-out things, and an option when the product has options.
  assert.equal((await apiB("PUT", `/me/stock-alerts/${shirt.id}`)).status, 400, "choose an option");
  assert.equal((await apiB("PUT", `/me/stock-alerts/${shirt.id}?variantId=${medium.id}`)).status, 400, "in stock");
  assert.equal((await apiB("PUT", `/me/stock-alerts/${shirt.id}?variantId=${large.id}`)).status, 204);
  assert.equal((await apiB("PUT", `/me/stock-alerts/${gone.id}`)).status, 204);
  assert.equal((await apiB("PUT", `/me/stock-alerts/${gone.id}`)).status, 204, "twice is fine");
  assert.deepEqual((await apiB("GET", `/me/stock-alerts/${shirt.id}`)).body.watching, [large.id]);

  // Restock however it happens: the trigger marks the alert; the worker sends it once.
  await prisma.product.update({ where: { id: gone.id }, data: { quantity: { increment: 5 } } });
  await prisma.$executeRaw`UPDATE "ProductVariant" SET "quantity" = 2 WHERE "id" = ${large.id}`;
  await drain();
  assert.deepEqual((await alerts()).map((n) => n.body).sort(), ["Ankara is available again", "Shirt (L) is available again"]);
  assert.equal(await prisma.stockAlert.count({ where: { userId: buyerUser.id } }), 0);

  // Sold out again before the worker ran: the alert waits for the next restock.
  await prisma.product.update({ where: { id: gone.id }, data: { quantity: 0 } });
  await apiB("PUT", `/me/stock-alerts/${gone.id}`);
  await prisma.product.update({ where: { id: gone.id }, data: { quantity: 1 } });
  await prisma.product.update({ where: { id: gone.id }, data: { quantity: 0 } });
  await drain();
  assert.equal((await alerts()).length, 2);
  const waiting = await prisma.stockAlert.findFirst({ where: { userId: buyerUser.id } });
  assert.equal(waiting.readyAt, null);

  // Questions: signed in to ask; staff answer; only answered ones are public, first name only.
  assert.equal((await pub("POST", "/me/questions", { productId: gone.id, question: "Is it cotton?" })).status, 401);
  const asked = await apiB("POST", "/me/questions", { productId: gone.id, question: "Is it cotton?" });
  assert.equal(asked.status, 201);
  const spam = (await apiB("POST", "/me/questions", { productId: gone.id, question: "Buy crypto now" })).body.question;
  assert.equal((await pub("GET", `/public/products/${gone.id}/questions`)).body.total, 0);
  const open = (await apiS("GET", `/shops/${shop.id}/questions`)).body.questions;
  assert.equal(open.length, 2);
  assert.equal(open[0].askerName, "Bayo");
  assert.equal((await apiS("POST", `/shops/${shop.id}/questions/${asked.body.question.id}/answer`, { answer: "Yes, 100% cotton" })).status, 200);
  assert.equal((await apiS("POST", `/shops/${shop.id}/questions/${spam.id}/hide`)).status, 204);
  const shown = (await pub("GET", `/public/products/${gone.id}/questions`)).body;
  assert.equal(shown.total, 1);
  assert.deepEqual([shown.questions[0].askerName, shown.questions[0].answer], ["Bayo", "Yes, 100% cotton"]);
  assert.equal(shown.questions[0].userId, undefined);
  const answered = await prisma.notification.findMany({ where: { userId: buyerUser.id, type: "question.answered" } });
  assert.equal(answered.length, 1);
  // Buyer's alerts list doesn't include seller notifications, and vice versa.
  const ownerNotes = (await apiA("GET", "/notifications?scope=buyer")).body.notifications;
  assert.equal(ownerNotes.length, 0);
  assert.equal((await apiB("GET", "/notifications?scope=buyer")).body.notifications.length, 3);
});

test("phase 3: event tracking and insights", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "ShopStat" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada" } });
  const staffUser = await prisma.user.create({ data: { phone: PHONES.c, name: "Chidi" } });
  const apiA = client(server, owner);
  const apiS = client(server, staffUser);
  const shop = (await apiA("POST", "/shops", { name: "Zz Stats Shop", phone: "08000099924", type: "ONLINE" })).body.shop;
  const other = (await apiA("POST", "/shops", { name: "Zz Stats Other", phone: "08000099923", type: "ONLINE" })).body.shop;
  await prisma.shopMember.create({ data: { shopId: shop.id, userId: staffUser.id, phone: PHONES.c, name: "Chidi", role: "STAFF", status: "ACTIVE" } });
  const bag = await prisma.product.create({ data: { shopId: shop.id, name: "Leather bag", priceKobo: 100_000, quantity: 2 } });
  const elsewhere = await prisma.product.create({ data: { shopId: other.id, name: "Cap", priceKobo: 100_000, quantity: 2 } });
  const send = (events, ua = "Mozilla/5.0 (Linux; Android 14) Chrome/131") =>
    fetch(`${server.base}/api/public/events`, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": ua }, body: JSON.stringify({ events }) });

  assert.equal(
    (
      await send([
        { kind: "STORE_VIEW", shopId: shop.id },
        { kind: "STORE_VIEW", shopId: shop.id },
        { kind: "PRODUCT_VIEW", shopId: shop.id, productId: bag.id },
        { kind: "WHATSAPP_TAP", shopId: shop.id },
        // Dropped: product of another shop, unknown kind, server-only kind, bad id.
        { kind: "PRODUCT_VIEW", shopId: shop.id, productId: elsewhere.id },
        { kind: "ORDER_PLACED", shopId: shop.id },
        { kind: "SEARCH", shopId: shop.id },
        { kind: "CALL_TAP", shopId: "nope" },
      ])
    ).status,
    204
  );
  await send([{ kind: "STORE_VIEW", shopId: shop.id }]);
  await send([{ kind: "STORE_VIEW", shopId: shop.id }], "WhatsApp/2.23.20.0");
  assert.equal((await send([{ kind: "STORE_VIEW", shopId: shop.id, extra: 1 }])).status, 400);

  // Searches on the store count; "show more" pages don't.
  const pub = client(server, null);
  await pub("GET", `/public/shops/${shop.slug}/products?q=${encodeURIComponent("  Leather BAG!! ")}`);
  await pub("GET", `/public/shops/${shop.slug}/products?q=leather%20bag`);
  await new Promise((r) => setTimeout(r, 100));

  const rows = await prisma.shopStat.findMany({ where: { shopId: shop.id }, orderBy: [{ kind: "asc" }, { key: "asc" }] });
  assert.deepEqual(
    rows.map((r) => [r.kind, r.key, r.count]),
    [
      ["STORE_VIEW", "", 2],
      ["PRODUCT_VIEW", bag.id, 1],
      ["WHATSAPP_TAP", "", 1],
      ["SEARCH", "leather bag", 2],
    ]
  );

  assert.equal((await apiS("GET", `/shops/${shop.id}/insights`)).status, 403, "staff don't see reports");
  const ins = (await apiA("GET", `/shops/${shop.id}/insights?days=7`)).body;
  assert.equal(ins.totals.STORE_VIEW, 2);
  assert.equal(ins.series.length, 7);
  assert.equal(ins.series.at(-1).views, 3);
  assert.deepEqual(ins.topProducts.map((p) => [p.name, p.views]), [["Leather bag", 1]]);
  assert.deepEqual(ins.topSearches, [{ term: "leather bag", count: 2 }]);
  assert.equal((await apiA("GET", `/shops/${shop.id}/insights?days=5`)).status, 400);
});
