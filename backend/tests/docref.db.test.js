const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const prisma = require("../src/config/prismaClient");

// Own phone numbers: test files run in parallel and each cleans up its own users.
const PHONE = "+2348000099971";

const cleanup = async () => {
  const user = await prisma.user.findUnique({ where: { phone: PHONE }, select: { id: true } });
  if (!user) return;
  const shopIds = (await prisma.shop.findMany({ where: { ownerId: user.id }, select: { id: true } })).map((s) => s.id);
  await prisma.invoice.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
  await prisma.user.delete({ where: { id: user.id } });
};

const sale = (shop, number, data = {}) =>
  prisma.invoice.create({
    data: { shopId: shop.id, number, subtotalKobo: 1000, totalKobo: 1000, publicToken: crypto.randomBytes(16).toString("hex"), ...data },
  });

test("document numbers: kind, shop code, Enugu date and hour, daily count; given once, never changed", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "DocCounter" LIMIT 1`;
  } catch {
    return t.skip("database with migrations not available");
  }
  await cleanup();
  t.after(cleanup);
  const owner = await prisma.user.create({ data: { phone: PHONE, name: "Ada" } });
  const shop = await prisma.shop.create({ data: { ownerId: owner.id, name: "Zz Numbers", slug: `zz-numbers-${Date.now()}`, subdomain: `zz-num-${Date.now()}`, phone: "+2348000099971", type: "ONLINE" } });
  assert.match(shop.code, /^[A-HJ-NP-Z2-9]{4}$/, "every shop gets a code it never loses");

  // 22:30 UTC on 12 Dec is 23:30 in Enugu; 23:30 UTC is already 13 Dec, 00:30.
  const late = await sale(shop, 1, { issuedAt: new Date("2026-12-12T22:30:00Z") });
  assert.equal(late.invoiceRef, `I${shop.code}26121223001`);
  const next = await sale(shop, 2, { issuedAt: new Date("2026-12-12T22:50:00Z") });
  assert.equal(next.invoiceRef, `I${shop.code}26121223002`, "same day: the count goes on");
  const newDay = await sale(shop, 3, { issuedAt: new Date("2026-12-12T23:30:00Z") });
  assert.equal(newDay.invoiceRef, `I${shop.code}26121300001`, "a new Enugu day starts again at 001");
  const order = await sale(shop, 4, { issuedAt: new Date("2026-12-12T23:40:00Z"), source: "STOREFRONT", fulfillment: "PICKUP", orderStatus: "NEW" });
  assert.equal(order.invoiceRef, `O${shop.code}26121300001`, "online orders have their own count");

  // Paying gives the receipt its own number, dated when paid.
  const paid = await prisma.invoice.update({
    where: { id: late.id },
    data: { status: "PAID", paidKobo: 1000, paidAt: new Date("2026-12-13T09:05:00Z"), receiptNumber: 1 },
  });
  assert.equal(paid.receiptRef, `R${shop.code}26121310001`);

  // Numbers can't be edited once given.
  await assert.rejects(prisma.invoice.update({ where: { id: late.id }, data: { invoiceRef: "IAAAA26121300999" } }), /cannot be changed/);
  await assert.rejects(prisma.invoice.update({ where: { id: late.id }, data: { receiptRef: "RAAAA26121300999" } }), /cannot be changed/);

  // Many sales at the same moment never share a number.
  const at = new Date("2026-12-14T08:00:00Z");
  const burst = await Promise.all(Array.from({ length: 12 }, (_, i) => sale(shop, 100 + i, { issuedAt: at })));
  const refs = burst.map((b) => b.invoiceRef).sort();
  assert.equal(new Set(refs).size, 12);
  assert.equal(refs[0], `I${shop.code}26121409001`);
  assert.equal(refs[11], `I${shop.code}26121409012`);
});

test("sales search finds a sale by its number, whole or in part, even with 0 typed for O", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "DocCounter" LIMIT 1`;
  } catch {
    return t.skip("database with migrations not available");
  }
  const { listInvoices } = require("../src/modules/sales/invoice.service");
  const phone = "+2348000099972";
  const old = await prisma.user.findUnique({ where: { phone } });
  if (old) {
    await prisma.invoice.deleteMany({ where: { shop: { ownerId: old.id } } });
    await prisma.shop.deleteMany({ where: { ownerId: old.id } });
    await prisma.user.delete({ where: { id: old.id } });
  }
  const owner = await prisma.user.create({ data: { phone, name: "Obi" } });
  t.after(async () => {
    await prisma.invoice.deleteMany({ where: { shop: { ownerId: owner.id } } });
    await prisma.shop.deleteMany({ where: { ownerId: owner.id } });
    await prisma.user.delete({ where: { id: owner.id } });
  });
  const shop = await prisma.shop.create({ data: { ownerId: owner.id, name: "Zz Search", slug: `zz-search-${Date.now()}`, subdomain: `zz-srch-${Date.now()}`, phone, type: "ONLINE" } });
  const order = await sale(shop, 1, { source: "STOREFRONT", fulfillment: "PICKUP", orderStatus: "NEW", createdById: owner.id });
  const find = async (q) => (await listInvoices(shop.id, owner.id, { q, limit: 10 })).invoices.map((i) => i.id);
  assert.deepEqual(await find(order.invoiceRef), [order.id]);
  assert.deepEqual(await find(order.invoiceRef.toLowerCase()), [order.id]);
  assert.deepEqual(await find(`0${order.invoiceRef.slice(1)}`), [order.id], "0 typed for O");
  assert.deepEqual(await find(order.invoiceRef.slice(-3)), [order.id], "the day's count alone");
});

test("purchases get document numbers in the same format: P, shop code, Enugu date and hour, daily count", async (t) => {
  try {
    await prisma.$queryRaw`SELECT "ref" FROM "Purchase" LIMIT 1`;
  } catch {
    return t.skip("database with migrations not available");
  }
  const phone = "+2348000099973";
  const drop = async () => {
    const u = await prisma.user.findUnique({ where: { phone }, select: { id: true } });
    if (!u) return;
    await prisma.purchase.deleteMany({ where: { shop: { ownerId: u.id } } });
    await prisma.shop.deleteMany({ where: { ownerId: u.id } });
    await prisma.user.delete({ where: { id: u.id } });
  };
  await drop();
  t.after(drop);
  const owner = await prisma.user.create({ data: { phone, name: "Chuks" } });
  const shop = await prisma.shop.create({ data: { ownerId: owner.id, name: "Zz Purchases", slug: `zz-pur-${Date.now()}`, subdomain: `zz-pur-${Date.now()}`, phone, type: "ONLINE" } });
  const buy = (number, at) => prisma.purchase.create({ data: { shopId: shop.id, number, totalKobo: 5000, purchasedAt: new Date(at) } });

  const a = await buy(1, "2026-12-18T09:20:00Z"); // 10:20 in Enugu
  assert.equal(a.ref, `P${shop.code}26121810001`);
  const b = await buy(2, "2026-12-18T15:00:00Z");
  assert.equal(b.ref, `P${shop.code}26121816002`, "same day: the count goes on");
  const c = await buy(3, "2026-12-18T23:10:00Z"); // already 19 Dec in Enugu
  assert.equal(c.ref, `P${shop.code}26121900001`, "a new Enugu day starts again at 001");
  await assert.rejects(prisma.purchase.update({ where: { id: a.id }, data: { ref: "PAAAA26121800999" } }), /cannot be changed/);
});
