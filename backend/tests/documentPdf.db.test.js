// The invoice / receipt PDF download: a real PDF named after the document number, exact amounts.
require("dotenv").config({ quiet: true });
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const zlib = require("zlib");
const prisma = require("../src/config/prismaClient");
const { startServer } = require("./helpers");

// Own phone number: test files run in parallel and each cleans up its own users.
const PHONE = "+2348000099975";

const cleanup = async () => {
  const user = await prisma.user.findUnique({ where: { phone: PHONE }, select: { id: true } });
  if (!user) return;
  const shopIds = (await prisma.shop.findMany({ where: { ownerId: user.id }, select: { id: true } })).map((s) => s.id);
  await prisma.invoiceItem.deleteMany({ where: { invoice: { shopId: { in: shopIds } } } });
  await prisma.invoice.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
  await prisma.user.delete({ where: { id: user.id } });
};

// The text drawn on the page, from the PDF's (deflated) content streams. Fonts are embedded as
// glyph ids, so we check the text through the font's ToUnicode maps instead: enough to see digits.
const streams = (buf) =>
  [...buf.toString("latin1").matchAll(/\bstream\r?\n([\s\S]*?)\r?\nendstream/g)].flatMap(([, body]) => {
    try {
      return [zlib.inflateSync(Buffer.from(body, "latin1")).toString("latin1")];
    } catch {
      return [];
    }
  });

test("document PDF: real A4 PDF, named after the number, 404 for a wrong link", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "DocCounter" LIMIT 1`;
  } catch {
    return t.skip("database with migrations not available");
  }
  await cleanup();
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const owner = await prisma.user.create({ data: { phone: PHONE, name: "Ada" } });
  const shop = await prisma.shop.create({ data: { ownerId: owner.id, name: "Zz Pdf Shop", slug: `zz-pdf-${Date.now()}`, subdomain: `zz-pdf-${Date.now()}`, phone: PHONE, type: "ONLINE" } });
  const token = crypto.randomBytes(16).toString("hex");
  const inv = await prisma.invoice.create({
    data: {
      shopId: shop.id, number: 1, subtotalKobo: 1875050, totalKobo: 1875050, publicToken: token,
      status: "PAID", paidKobo: 1875050, paidAt: new Date(), receiptNumber: 1, paymentMethod: "TRANSFER",
      items: { create: [{ position: 0, description: "Rice 50kg", unitPriceKobo: 1875050, quantity: 1, lineTotalKobo: 1875050 }] },
    },
  });

  const res = await fetch(`${server.base}/api/public/documents/${token}/pdf`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/pdf");
  assert.equal(res.headers.get("content-disposition"), `attachment; filename="${inv.receiptRef}.pdf"`);
  assert.match(res.headers.get("cache-control"), /no-store/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(0, 5).toString(), "%PDF-");
  assert.match(buf.toString("latin1"), /\/MediaBox \[0 0 595\.28 841\.89\]/, "A4 page");
  assert.match(buf.toString("latin1"), /NotoSans/, "embedded font that has the naira sign");
  // The ToUnicode map carries every character used, including ₦ (U+20A6).
  assert.ok(streams(buf).some((x) => /<20a6>/i.test(x)), "naira sign drawn");

  assert.equal((await fetch(`${server.base}/api/public/documents/not-a-real-token/pdf`)).status, 404);
});
