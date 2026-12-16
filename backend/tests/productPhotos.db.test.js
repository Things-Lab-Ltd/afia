const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const { startServer } = require("./helpers");
const prisma = require("../src/config/prismaClient");
const { signAccessToken } = require("../src/modules/auth/token.service");

// Test-only phone; everything created with it is removed before and after.
const PHONE = "+2348000099991";
const UPLOADS = path.join(__dirname, "../public/uploads/products");

const cleanup = async () => {
  const user = await prisma.user.findUnique({ where: { phone: PHONE }, select: { id: true } });
  if (!user) return;
  const shops = await prisma.shop.findMany({ where: { ownerId: user.id }, select: { id: true } });
  await prisma.$transaction([
    prisma.$executeRaw`SET LOCAL session_replication_role = replica`,
    prisma.activityLog.deleteMany({ where: { OR: [{ shopId: { in: shops.map((s) => s.id) } }, { actorId: user.id }] } }),
  ]);
  await prisma.shop.deleteMany({ where: { id: { in: shops.map((s) => s.id) } } });
  await prisma.user.delete({ where: { id: user.id } });
};

// Every saved photo file, to prove a failed save leaves none behind (local storage, as in tests).
const savedFiles = () => (fs.existsSync(UPLOADS) ? fs.readdirSync(UPLOADS, { recursive: true }).filter((f) => f.endsWith(".webp")) : []);

test("a new product and its photos are saved together or not at all", async (t) => {
  if (process.env.CLOUDINARY_URL) {
    t.skip("runs with local photo storage only");
    return;
  }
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

  const owner = await prisma.user.create({ data: { phone: PHONE } });
  const auth = { Authorization: `Bearer ${signAccessToken(owner)}` };
  const shop = (
    await (
      await fetch(`${server.base}/api/shops`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Photo Test Shop", phone: "08000099991", type: "ONLINE" }),
      })
    ).json()
  ).shop;

  const photo = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#2f7d4a" } }).png().toBuffer();
  const send = async (data, files) => {
    const form = new FormData();
    form.append("data", typeof data === "string" ? data : JSON.stringify(data));
    files.forEach((f, i) => form.append("images", new Blob([f], { type: "image/png" }), `p${i}.png`));
    const res = await fetch(`${server.base}/api/shops/${shop.id}/products`, { method: "POST", headers: auth, body: form });
    return { status: res.status, body: await res.json() };
  };
  const count = (name) => prisma.product.count({ where: { shopId: shop.id, name } });

  // Product and two photos in one request.
  const before = savedFiles().length;
  const ok = await send({ name: "Green bag", priceKobo: 250050, quantity: 3 }, [photo, photo]);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.product.images.length, 2);
  assert.deepEqual(ok.body.product.images.map((i) => i.position), [0, 1]);
  assert.ok(ok.body.product.images.every((i) => i.url.includes(`/products/${ok.body.product.id}/`)));
  assert.equal(savedFiles().length, before + 2);

  // One photo can't be read: nothing saved, and the good photo is deleted again.
  const broken = await send({ name: "Broken photo bag", priceKobo: 1000, quantity: 1 }, [photo, Buffer.from("not an image")]);
  assert.equal(broken.status, 400);
  assert.match(broken.body.message, /couldn't be read/);
  assert.equal(await count("Broken photo bag"), 0);
  assert.equal(savedFiles().length, before + 2);

  // A category that doesn't exist: refused with a plain message, nothing saved.
  const refused = await send({ name: "No such category bag", priceKobo: 1000, quantity: 1, categoryId: "00000000-0000-4000-8000-000000000000" }, [photo]);
  assert.equal(refused.status, 400, JSON.stringify(refused.body));
  assert.match(refused.body.message, /category isn't available/);
  assert.equal(await count("No such category bag"), 0);
  assert.equal(savedFiles().length, before + 2);

  // Bad details are refused before any photo is uploaded.
  const invalid = await send({ name: "", priceKobo: 1000 }, [photo]);
  assert.equal(invalid.status, 400);
  assert.equal(savedFiles().length, before + 2);
  const garbled = await send("{not json", [photo]);
  assert.equal(garbled.status, 400);
  assert.match(garbled.body.message, /didn't come through/);

  // Too many photos: a plain message.
  const many = await send({ name: "Many photos bag", priceKobo: 1000, quantity: 1 }, Array(6).fill(photo));
  assert.equal(many.status, 400);
  assert.match(many.body.message, /up to 5 photos/);
  assert.equal(await count("Many photos bag"), 0);

  // Deleting the product deletes its photo files.
  const del = await fetch(`${server.base}/api/shops/${shop.id}/products/${ok.body.product.id}`, { method: "DELETE", headers: auth });
  assert.equal(del.status, 204);
  assert.equal(savedFiles().length, before);
});
