// End-to-end Phase 1 checks over HTTP against the real database (npm run db:start). Skipped when it isn't reachable.
require("dotenv").config({ quiet: true });
const { startServer } = require("./helpers");
const test = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../src/config/prismaClient");
const { signAccessToken } = require("../src/modules/auth/token.service");
const { linkInvites } = require("../src/modules/members/member.service");
const { shopsInBbox } = require("../src/modules/discovery/discovery.service");

// Test-only phone range; everything created with these is removed before and after.
const PHONES = { owner: "+2348000099901", staff: "+2348000099902", admin: "+2348000099903", invitee: "+2348000099904" };

const cleanup = async () => {
  const users = await prisma.user.findMany({ where: { phone: { in: Object.values(PHONES) } }, select: { id: true } });
  const shops = await prisma.shop.findMany({ where: { ownerId: { in: users.map((u) => u.id) } }, select: { id: true } });
  const shopIds = shops.map((s) => s.id);
  // Activity history is append-only; the test bypasses the trigger for its own rows only.
  await prisma.$transaction([
    prisma.$executeRaw`SET LOCAL session_replication_role = replica`,
    prisma.activityLog.deleteMany({ where: { OR: [{ shopId: { in: shopIds } }, { actorId: { in: users.map((u) => u.id) } }] } }),
  ]);
  await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
  await prisma.user.deleteMany({ where: { phone: { in: Object.values(PHONES) } } });
};

test("phase 1 flow: store types, variants, bulk prices, staff, activity, admin", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "ShopMember" LIMIT 1`;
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

  const owner = await prisma.user.create({ data: { phone: PHONES.owner, name: "Ada" } });
  const staffUser = await prisma.user.create({ data: { phone: PHONES.staff, email: "p1-staff@afia.test", emailVerifiedAt: new Date() } });
  const admin = await prisma.user.create({ data: { phone: PHONES.admin, role: "ADMIN" } });

  const as = (user) => async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(user)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const ownerApi = as(owner);
  const staffApi = as(staffUser);
  const adminApi = as(admin);

  // Store types
  const noPin = await ownerApi("POST", "/shops", { name: "Ada Shoes", phone: "08000099901" });
  assert.equal(noPin.status, 400, "a physical shop needs a pin");
  const shop = (await ownerApi("POST", "/shops", { name: "Ada Shoes", phone: "08000099901", latitude: 6.44, longitude: 7.5 })).body.shop;
  assert.equal(shop.type, "PHYSICAL");
  assert.equal(shop.myRole, "OWNER");
  const online = (await ownerApi("POST", "/shops", { name: "Ada Online", phone: "08000099901", type: "ONLINE" })).body.shop;
  assert.equal(online.latitude, null);
  const onMap = await shopsInBbox({ minLng: 7.4, minLat: 6.3, maxLng: 7.6, maxLat: 6.5 });
  assert.ok(onMap.some((s) => s.id === shop.id) && !onMap.some((s) => s.id === online.id), "only physical shops are on the map");

  // Variants + bulk prices + cost
  const created = await ownerApi("POST", `/shops/${shop.id}/products`, {
    name: "Leather sandal",
    priceKobo: 1000000,
    costKobo: 600000,
    priceTiers: [{ minQty: 3, priceKobo: 900000 }],
    variantOptions: [{ name: "Size", values: ["41", "42"] }],
    variants: [
      { name: "41", attributes: { Size: "41" }, quantity: 2 },
      { name: "42", attributes: { Size: "42" }, quantity: 1, priceKobo: 1100000 },
    ],
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const product = created.body.product;
  assert.equal(product.quantity, 3, "product stock is the sum of its variants");
  const [v41, v42] = product.variants;

  // Staff are invited by email. An existing account with that (confirmed) email starts at once;
  // others are linked when they log in with it, never through an unconfirmed address.
  const invite = await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Chidi", email: " P1-Staff@afia.test ", role: "STAFF" });
  assert.equal(invite.status, 201, JSON.stringify(invite.body));
  assert.deepEqual([invite.body.member.status, invite.body.member.email], ["ACTIVE", "p1-staff@afia.test"]);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Chidi again", email: "p1-staff@afia.test" })).status, 409, "same email twice");
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/members`, { name: "No email", phone: "08000099905" })).status, 400, "an email is needed");
  const pending = await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Uche", email: "p1-invitee@afia.test", phone: "" });
  assert.deepEqual([pending.body.member.status, pending.body.member.phone], ["INVITED", null]);
  const invitee = await prisma.user.create({ data: { phone: PHONES.invitee, email: "p1-invitee@afia.test" } });
  await linkInvites(invitee);
  assert.equal((await prisma.shopMember.findUnique({ where: { id: pending.body.member.id } })).status, "INVITED", "unconfirmed email doesn't link");
  await linkInvites(await prisma.user.update({ where: { id: invitee.id }, data: { emailVerifiedAt: new Date() } }));
  const linked = await prisma.shopMember.findUnique({ where: { id: pending.body.member.id } });
  assert.equal(linked.status, "ACTIVE");
  assert.equal((await prisma.user.findUnique({ where: { id: invitee.id } })).name, "Uche");
  assert.equal((await staffApi("GET", `/shops/${online.id}`)).status, 404, "staff only see the branch they were added to");

  const staffShops = (await staffApi("GET", "/shops")).body.shops;
  assert.deepEqual(staffShops.map((s) => [s.id, s.myRole]), [[shop.id, "STAFF"]]);
  const staffProducts = (await staffApi("GET", `/shops/${shop.id}/products`)).body.products;
  assert.equal(staffProducts[0].costKobo, undefined, "staff don't see cost prices");
  assert.equal(staffProducts[0].variants[0].costKobo, undefined);

  // Selling variants
  const noVariant = await staffApi("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: product.id, quantity: 1 }], paid: { method: "CASH" } });
  assert.equal(noVariant.status, 400);
  const sale = await staffApi("POST", `/shops/${shop.id}/invoices`, {
    items: [
      { productId: product.id, variantId: v41.id, quantity: 2 },
      { productId: product.id, variantId: v42.id, quantity: 1 },
    ],
    paid: { method: "CASH" },
  });
  assert.equal(sale.status, 201, JSON.stringify(sale.body));
  const inv = sale.body.invoice;
  assert.equal(inv.items[0].unitPriceKobo, 900000, "3 pairs together reach the bulk price");
  assert.equal(inv.items[1].unitPriceKobo, 1100000, "a variant with its own price keeps it");
  assert.equal(inv.items[0].description, "Leather sandal — 41");
  assert.equal(inv.items[0].unitCostKobo, undefined, "staff don't see costs on documents");
  assert.equal(inv.createdBy.id, staffUser.id);
  const stockAfter = await prisma.productVariant.findMany({ where: { productId: product.id }, orderBy: { position: "asc" } });
  assert.deepEqual(stockAfter.map((v) => v.quantity), [0, 0]);
  assert.equal((await prisma.product.findUnique({ where: { id: product.id } })).quantity, 0);
  const savedItem = await prisma.invoiceItem.findFirst({ where: { invoiceId: inv.id, variantId: v41.id } });
  assert.equal(Number(savedItem.unitCostKobo), 600000, "cost is saved for profit reports");

  // Staff limits
  assert.equal((await staffApi("POST", `/shops/${shop.id}/invoices/${inv.id}/cancel`)).status, 403);
  assert.equal((await staffApi("POST", `/shops/${shop.id}/products/${product.id}/stock`, { change: 5, reason: "RESTOCK", variantId: v41.id })).status, 403);
  assert.equal((await staffApi("GET", `/shops/${shop.id}/activity`)).status, 403);
  assert.equal((await staffApi("GET", `/shops/${shop.id}/members`)).status, 403);
  assert.equal((await staffApi("PATCH", `/shops/${shop.id}`, { name: "Mine now" })).status, 403);
  const staffSummary = (await staffApi("GET", `/shops/${shop.id}/summary`)).body;
  assert.equal(staffSummary.scope, "mine");
  assert.equal(staffSummary.today.salesKobo, 2900000);

  // Owner sees who sold it, cancels, and stock goes back per variant
  const list = (await ownerApi("GET", `/shops/${shop.id}/invoices`)).body.invoices;
  assert.equal(list[0].createdBy.id, staffUser.id);
  const ownerSale = await ownerApi("POST", `/shops/${shop.id}/invoices`, { items: [{ description: "Polish", unitPriceKobo: 50000, quantity: 1 }] });
  const staffList = (await staffApi("GET", `/shops/${shop.id}/invoices`)).body.invoices;
  assert.ok(!staffList.some((i) => i.id === ownerSale.body.invoice.id), "staff only see their own sales");
  assert.equal((await staffApi("GET", `/shops/${shop.id}/invoices/${ownerSale.body.invoice.id}`)).status, 404);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/invoices/${inv.id}/cancel`)).status, 200);
  const restored = await prisma.productVariant.findMany({ where: { productId: product.id }, orderBy: { position: "asc" } });
  assert.deepEqual(restored.map((v) => v.quantity), [2, 1]);
  assert.equal((await prisma.product.findUnique({ where: { id: product.id } })).quantity, 3);

  // Variant stock adjustment
  const restock = await ownerApi("POST", `/shops/${shop.id}/products/${product.id}/stock`, { change: 4, reason: "RESTOCK", variantId: v42.id });
  assert.equal(restock.status, 200);
  assert.equal(restock.body.product.quantity, 7);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/products/${product.id}/stock`, { change: 4, reason: "RESTOCK" })).status, 400);

  // Owner typing a new quantity is recorded as a stock adjustment
  const simple = (await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Shoe polish", priceKobo: 50000, quantity: 5 })).body.product;
  await ownerApi("PATCH", `/shops/${shop.id}/products/${simple.id}`, { quantity: 8 });
  const moves = await prisma.stockMovement.findMany({ where: { productId: simple.id } });
  assert.deepEqual(moves.map((m) => [m.change, m.reason, m.createdById]), [[3, "ADJUSTMENT", owner.id]]);

  // Suspending staff cuts access at once
  await ownerApi("PATCH", `/shops/${shop.id}/members/${invite.body.member.id}`, { status: "SUSPENDED" });
  assert.equal((await staffApi("GET", `/shops/${shop.id}`)).status, 404);

  // Activity history: recorded, and can't be edited
  const activity = (await ownerApi("GET", `/shops/${shop.id}/activity?limit=50`)).body.activity;
  const actions = activity.map((a) => a.action);
  for (const a of ["shop.created", "product.created", "staff.invited", "sale.paid", "sale.cancelled", "stock.adjusted", "staff.suspended"]) {
    assert.ok(actions.includes(a), `activity has ${a}`);
  }
  assert.equal(activity.find((a) => a.action === "sale.paid").actorId, staffUser.id, "the sale is credited to the staff member");
  await assert.rejects(prisma.activityLog.delete({ where: { id: activity[0].id } }), /cannot be changed or deleted/);
  await assert.rejects(prisma.activityLog.update({ where: { id: activity[0].id }, data: { summary: "x" } }), /cannot be changed or deleted/);

  // Closed today
  const tomorrow = new Date(Date.now() + 25 * 3600 * 1000 + 3600 * 1000).toISOString().slice(0, 10);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/closed`, { reopenOn: "2020-01-01" })).status, 400);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/closed`, { reopenOn: tomorrow, note: "Burial" })).status, 200);
  let pub = (await ownerApi("GET", `/public/shops/${shop.slug}`)).body.shop;
  assert.ok(pub.closedUntil && pub.closedNote === "Burial");
  const pubSandal = pub.products.find((p) => p.id === product.id);
  assert.equal(pubSandal.variants.length, 2);
  assert.ok(pub.products.every((p) => p.costKobo === undefined), "buyers never see cost");
  await ownerApi("POST", `/shops/${shop.id}/closed`, { reopenOn: null });

  // Admin
  assert.equal((await ownerApi("GET", "/admin/stats")).status, 403);
  const queue = (await adminApi("GET", "/admin/shops?queue=1&limit=100")).body.shops;
  assert.ok(queue.some((s) => s.id === shop.id) && !queue.some((s) => s.id === online.id));
  assert.equal((await adminApi("POST", `/admin/shops/${online.id}/verify`)).status, 400);
  assert.equal((await adminApi("POST", `/admin/shops/${shop.id}/verify`)).body.shop.status, "VERIFIED");
  pub = (await ownerApi("GET", `/public/shops/${shop.slug}`)).body.shop;
  assert.equal(pub.visitInStore, true);
  assert.equal((await adminApi("POST", `/admin/shops/${shop.id}/suspend`, { reason: "x" })).status, 400, "reason too short");
  assert.equal((await adminApi("POST", `/admin/shops/${shop.id}/suspend`, { reason: "Fake listings" })).body.shop.status, "SUSPENDED");
  assert.equal((await ownerApi("GET", `/public/shops/${shop.slug}`)).status, 404);
  const detail = (await adminApi("GET", `/admin/shops/${shop.id}`)).body.shop;
  assert.ok(detail.activity.some((a) => a.action === "admin.suspend"));
  const stats = (await adminApi("GET", "/admin/stats")).body;
  assert.ok(stats.shops.total >= 2 && stats.shops.online >= 1);

  assert.equal((await ownerApi("GET", `/shops/${shop.id}`)).body.shop.suspendedReason, "Fake listings");
  // Lifting a suspension gives back the badge the shop had
  assert.equal((await adminApi("POST", `/admin/shops/${shop.id}/unsuspend`)).body.shop.status, "VERIFIED");

  // The owner hears each decision; by email only once their email is confirmed.
  const told = await prisma.notification.findMany({ where: { userId: owner.id, type: { startsWith: "shop." } }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(told.map((n) => n.type), ["shop.verified", "shop.suspended", "shop.unsuspended"]);
  assert.ok(told.every((n) => n.emailState === "NONE"), "no confirmed email: nothing sent, nothing failed");
  await prisma.user.update({ where: { id: owner.id }, data: { email: "p1-owner@afia.test", emailVerifiedAt: new Date() } });
  await adminApi("POST", `/admin/shops/${shop.id}/suspend`, { reason: "Checking emails" });
  const mailed = await prisma.notification.findFirst({ where: { userId: owner.id, type: "shop.suspended" }, orderBy: { createdAt: "desc" } });
  assert.equal(mailed.emailState, "SENT", "emailed before the reply");
  assert.equal((await adminApi("POST", `/admin/shops/${shop.id}/unsuspend`)).body.shop.status, "VERIFIED");

  // Moving a verified pin resets verification
  const moved = await ownerApi("PATCH", `/shops/${shop.id}`, { latitude: 6.45, longitude: 7.51 });
  assert.equal(moved.body.shop.status, "UNVERIFIED");
});
