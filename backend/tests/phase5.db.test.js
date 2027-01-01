const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const prisma = require("../src/config/prismaClient");
const { startServer } = require("./helpers");
const { signAccessToken } = require("../src/modules/auth/token.service");
const { watDate, watDateStart, DAY_MS } = require("../src/utils/time");
const { can } = require("../src/modules/access/permissions");

// Own phone numbers: test files run in parallel and each cleans up its own users.
const PHONES = { a: "+2348000099951", b: "+2348000099952", c: "+2348000099953", d: "+2348000099954", e: "+2348000099955", f: "+2348000099956" };
const PIN = { latitude: 6.4413, longitude: 7.4988 };

const cleanup = async () => {
  const users = await prisma.user.findMany({ where: { phone: { in: Object.values(PHONES) } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const shopIds = (await prisma.shop.findMany({ where: { ownerId: { in: ids } }, select: { id: true } })).map((s) => s.id);
  await prisma.activityLog.deleteMany({ where: { shopId: { in: shopIds } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.digestRun.deleteMany({ where: { userId: { in: ids } } });
  await prisma.marketRequestShop.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.marketRequest.deleteMany({ where: { userId: { in: ids } } });
  await prisma.shopStat.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.searchAreaStat.deleteMany({ where: { term: { startsWith: "zzp5" } } });
  await prisma.invoice.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.product.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
  await prisma.otpCode.deleteMany({ where: { phone: { in: Object.values(PHONES) } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
};

const client = (server, user) => async (method, path, body) => {
  const res = await fetch(`${server.base}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(user && { Authorization: `Bearer ${signAccessToken(user)}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
};

const ready = async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "PostPlan" LIMIT 1`;
    return true;
  } catch {
    t.skip("database with migrations not available");
    return false;
  }
};

const setup = async (t) => {
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });
  const owner = await prisma.user.create({ data: { phone: PHONES.a, name: "Ada Obi" } });
  const api = client(server, owner);
  const shop = (await api("POST", "/shops", { name: "Zz Phase Five", phone: "08000099951", type: "PHYSICAL", ...PIN, area: "Ogui" })).body.shop;
  return { server, owner, api, shop };
};

// A paid sale recorded at a given time (for stamps, reports and qualifying).
const paidSale = (shopId, ownerId, { kobo = 100_000, at = new Date(), customerId = null, number }) =>
  prisma.invoice.create({
    data: { shopId, number, subtotalKobo: kobo, totalKobo: kobo, paidKobo: kobo, status: "PAID", paidAt: at, issuedAt: at, publicToken: crypto.randomBytes(16).toString("hex"), createdById: ownerId, customerId },
  });

test("phase 5: Daily Post makes one post, tracks visits and orders, counts the streak", async (t) => {
  if (!(await ready(t))) return;
  const { server, owner, api, shop } = await setup(t);
  const posts = require("../src/modules/posts/post.service");
  const soap = await prisma.product.create({ data: { shopId: shop.id, name: "Zz Soap", priceKobo: 50_000, quantity: 4 } });
  await prisma.product.create({ data: { shopId: shop.id, name: "Zz Empty", priceKobo: 10_000, quantity: 0 } });

  assert.equal((await api("PUT", `/shops/${shop.id}/post-plan`, { active: true, mode: "FIXED", productIds: [], minuteOfDay: 600, days: [0], captionTemplate: "x" })).status, 400, "fixed needs products");
  const plan = (await api("PUT", `/shops/${shop.id}/post-plan`, { active: true, mode: "ROTATE", minuteOfDay: posts.watNow(new Date()).minute, days: [0, 1, 2, 3, 4, 5, 6], captionTemplate: "{name} for {price} at {shop}: {link}" })).body.plan;
  assert.equal(plan.mode, "ROTATE");

  // The worker makes today's post once, even if run twice (two servers).
  await posts.runPosts();
  await posts.runPosts();
  const made = await prisma.dailyPost.findMany({ where: { shopId: shop.id } });
  assert.equal(made.length, 1);
  assert.equal(made[0].productId, soap.id, "sold-out products are skipped");
  assert.match(made[0].caption, /^Zz Soap for ₦500(\.00)? at Zz Phase Five: http.*\/d\/[A-Za-z0-9]{8}$/);
  const note = await prisma.notification.findFirst({ where: { userId: owner.id, type: "post.ready" } });
  assert.ok(note);

  // A visit from the link, then an order from the same phone, are credited to the post.
  const pub = client(server, null);
  const ua = { "User-Agent": "Mozilla/5.0 (Linux; Android 14)" };
  const ev = await fetch(`${server.base}/api/public/events`, { method: "POST", headers: { "Content-Type": "application/json", ...ua }, body: JSON.stringify({ events: [{ kind: "POST_VISIT", shopId: shop.id, code: made[0].code }] }) });
  assert.equal(ev.status, 204);
  await fetch(`${server.base}/api/public/events`, { method: "POST", headers: { "Content-Type": "application/json", ...ua }, body: JSON.stringify({ events: [{ kind: "POST_VISIT", shopId: crypto.randomUUID(), code: made[0].code }] }) });
  await api("PUT", `/shops/${shop.id}/ordering`, { acceptsOrders: true, zones: [] });
  const order = await pub("POST", `/public/shops/${shop.slug}/orders`, { buyer: { name: "Ngozi", phone: "08035550101" }, fulfillment: "PICKUP", items: [{ productId: soap.id, quantity: 1 }], postCode: made[0].code, clientRef: crypto.randomUUID() });
  assert.equal(order.status, 201, JSON.stringify(order.body));
  const history = (await api("GET", `/shops/${shop.id}/posts`)).body;
  assert.deepEqual([history.posts[0].visits, history.posts[0].orders], [1, 1], "only the right shop's visit counts");
  assert.equal(history.streak, 0, "not shared yet");
  await api("POST", `/shops/${shop.id}/posts/${made[0].id}/shared`);
  assert.equal((await api("GET", `/shops/${shop.id}/posts`)).body.streak, 1);
  assert.equal(posts.streakOf(["2026-12-10", "2026-12-11", "2026-12-12"], "2026-12-12"), 3);
  assert.equal(posts.streakOf(["2026-12-10", "2026-12-11"], "2026-12-12"), 2, "today not posted yet keeps yesterday's streak");
  assert.equal(posts.streakOf(["2026-12-09"], "2026-12-12"), 0);

  // The picture's data is public; another product can be picked; captions can be edited.
  const pic = await pub("GET", `/public/posts/${made[0].code}`);
  assert.deepEqual([pic.status, pic.body.post.product.name], [200, "Zz Soap"]);
  assert.equal((await api("POST", `/shops/${shop.id}/posts/${made[0].id}/product`, {})).status, 400, "nothing else in stock");
  assert.equal((await api("PATCH", `/shops/${shop.id}/posts/${made[0].id}`, { caption: "New words" })).body.post.caption, "New words");
  assert.match(pic.body.post.target, new RegExp(`/p/${soap.id}\\?dp=${made[0].code}$`), "the short link leads to the product, tagged");

  // More posts the same day, each with its own product and colour.
  const rice = await prisma.product.create({ data: { shopId: shop.id, name: "Zz Rice", priceKobo: 90_000, quantity: 2 } });
  const path = `/shops/${shop.id}/posts`;
  const second = await api("POST", path, { productId: rice.id });
  assert.deepEqual([second.status, second.body.post.product.name, second.body.post.auto], [201, "Zz Rice", false]);
  const blue = (await api("PATCH", `${path}/${second.body.post.id}`, { accent: "blue", keepAccent: true })).body.post;
  assert.deepEqual([blue.picture.shop.accent, blue.keepAccent], ["blue", true]);
  assert.notEqual(blue.imageUrl, second.body.post.imageUrl, "a new picture address, so the old one isn't reused");
  assert.equal((await api("PATCH", `${path}/${second.body.post.id}`, { accent: "nope" })).status, 400);
  assert.equal((await api("GET", `/shops/${shop.id}/post-plan`)).body.plan.accent, "blue");
  assert.equal((await api("POST", path, {})).body.post.picture.shop.accent, "blue", "next posts keep the colour");
  assert.equal((await api("PATCH", `${path}/${second.body.post.id}`, { keepAccent: false })).body.post.keepAccent, false);
  assert.equal((await api("GET", `/shops/${shop.id}/post-plan`)).body.plan.accent, null);
  assert.equal((await api("POST", path, { productId: crypto.randomUUID() })).status, 404);
  assert.equal((await api("GET", path)).body.posts.length, 3);

  // Removing the planned post: gone from the list, not made again today, its link still works.
  assert.equal((await api("DELETE", `${path}/${made[0].id}`)).status, 204);
  assert.equal((await api("DELETE", `${path}/${made[0].id}`)).status, 404);
  assert.equal((await api("GET", `${path}/${made[0].id}`)).status, 404);
  await posts.runPosts();
  assert.equal((await api("GET", path)).body.posts.length, 2);
  assert.equal((await pub("GET", `/public/posts/${made[0].code}`)).status, 200);
});

test("phase 5: owner report, loyalty stamps and rewards, birthdays", async (t) => {
  if (!(await ready(t))) return;
  const { server, owner, api, shop } = await setup(t);
  const report = require("../src/modules/reports/ownerReport.service");
  const loyalty = require("../src/modules/loyalty/loyalty.service");
  const rice = await prisma.product.create({ data: { shopId: shop.id, name: "Zz Rice", priceKobo: 200_000, quantity: 50 } });

  // Owner report text.
  await paidSale(shop.id, owner.id, { number: 9001, kobo: 300_000 });
  const r = (await api("GET", `/shops/${shop.id}/owner-report?period=day`)).body.report;
  assert.match(r.text, /\*Sales:\* ₦3,000(\.00)? from 1 sale/);
  assert.equal(r.salesKobo, 300_000);
  assert.doesNotMatch(r.text, /\p{Extended_Pictographic}/u);
  const staff = await prisma.user.create({ data: { phone: PHONES.b, name: "Bayo" } });
  await prisma.shopMember.create({ data: { shopId: shop.id, userId: staff.id, phone: PHONES.b, name: "Bayo", role: "STAFF", status: "ACTIVE" } });
  assert.equal((await client(server, staff)("GET", `/shops/${shop.id}/owner-report`)).status, 403);
  await api("PUT", `/shops/${shop.id}/notification-settings`, { saleMode: "EVERY", report: "DAILY", reportHour: 9 });
  const at9 = new Date(`${watDate()}T08:00:00Z`); // 9am in Enugu
  await report.runReports(at9);
  await report.runReports(at9);
  assert.equal(await prisma.notification.count({ where: { userId: owner.id, type: "report.day" } }), 1, "once per day");

  // Loyalty: every 2 purchases of ₦1,000+, 10% off.
  assert.equal((await client(server, staff)("PUT", `/shops/${shop.id}/loyalty`, { every: 2, rewardBps: 1000 })).status, 403, "owner sets it");
  await api("PUT", `/shops/${shop.id}/loyalty`, { every: 2, rewardBps: 1000, minKobo: 100_000, birthdayMessage: "Happy birthday {name} from {shop}!" });
  const sell = (body) => api("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: rice.id, quantity: 1 }], paid: { method: "CASH" }, clientRef: crypto.randomUUID(), ...body });
  const first = (await sell({ customer: { name: "Chioma Okafor", phone: "08035550177" } })).body.invoice;
  const customerId = first.customerId;
  assert.equal((await sell({ customer: { id: customerId }, loyalty: true })).status, 400, "not earned yet");
  await sell({ customer: { id: customerId } });
  let card = (await api("GET", `/shops/${shop.id}/customers/${customerId}/card`)).body.loyalty;
  assert.deepEqual([card.stamps, card.ready], [2, true]);
  // Staff can use the reward even though their discount limit is 0 (it's the shop's own rule).
  const rewarded = await client(server, staff)("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: rice.id, quantity: 1 }], paid: { method: "CASH" }, customer: { id: customerId }, loyalty: true, clientRef: crypto.randomUUID() });
  assert.equal(rewarded.status, 201, JSON.stringify(rewarded.body));
  assert.deepEqual([Number(rewarded.body.invoice.discountKobo), Number(rewarded.body.invoice.totalKobo)], [20_000, 180_000]);
  card = (await api("GET", `/shops/${shop.id}/customers/${customerId}/card`)).body.loyalty;
  assert.deepEqual([card.stamps, card.ready, card.rewardsUsed], [0, false, 1], "the reward sale isn't a stamp; the card restarts");
  assert.equal((await sell({ customer: { id: customerId }, loyalty: true })).status, 400, "can't use it twice");
  // Cancelling the reward sale gives the reward back.
  await api("POST", `/shops/${shop.id}/invoices/${rewarded.body.invoice.id}/cancel`);
  card = (await api("GET", `/shops/${shop.id}/customers/${customerId}/card`)).body.loyalty;
  assert.equal(card.ready, true);

  // Birthdays.
  assert.equal((await api("PUT", `/shops/${shop.id}/customers/${customerId}/birthday`, { birthMonth: 2, birthDay: 30 })).status, 400);
  const today = new Date(Date.now() + 3_600_000);
  await api("PUT", `/shops/${shop.id}/customers/${customerId}/birthday`, { birthMonth: today.getUTCMonth() + 1, birthDay: today.getUTCDate() });
  const bdays = (await api("GET", `/shops/${shop.id}/birthdays`)).body.birthdays;
  assert.deepEqual([bdays[0].inDays, bdays[0].message], [0, "Happy birthday Chioma from Zz Phase Five!"]);
  const nine = new Date(`${watDate()}T08:30:00Z`);
  await loyalty.runBirthdays(nine);
  await loyalty.runBirthdays(nine);
  assert.equal(await prisma.notification.count({ where: { userId: owner.id, type: "customer.birthday" } }), 1);
});

test("phase 5: bulk import, photo reading (dev), price freshness", async (t) => {
  if (!(await ready(t))) return;
  const { server, api, shop } = await setup(t);
  await prisma.product.create({ data: { shopId: shop.id, name: "Zz Existing", priceKobo: 10_000, quantity: 1 } });
  const csv = [
    "name,price,quantity,cost,category,description,barcode",
    "Zz Milk,\"₦1,500\",10,1200,,Tin,",
    "Zz Existing,900,1,,,,",
    "Zz Bad,abc,1,,,,",
    "Zz Milk,700,1,,,,",
    "Zz Ask,,3,,Unknown cat,,",
  ].join("\n");
  const preview = (await api("POST", `/shops/${shop.id}/products/import/preview`, { csv })).body;
  assert.deepEqual([preview.format, preview.total, preview.ready, preview.duplicates, preview.invalid], ["AFIA", 5, 2, 1, 2]);
  const done = (await api("POST", `/shops/${shop.id}/products/import`, { csv })).body;
  assert.equal(done.created, 2);
  const milk = await prisma.product.findFirst({ where: { shopId: shop.id, name: "Zz Milk" } });
  assert.deepEqual([Number(milk.priceKobo), Number(milk.costKobo), milk.quantity], [150_000, 120_000, 10]);
  assert.equal((await prisma.product.findFirst({ where: { shopId: shop.id, name: "Zz Ask" } })).priceMode, "CALL_FOR_PRICE");
  // A WhatsApp/Facebook catalogue export.
  const meta = "id,title,description,availability,condition,price,link,image_link,brand\n1,Zz Shoe,Leather,in stock,new,15000.00 NGN,https://x,https://y,Clarks\n";
  const m = (await api("POST", `/shops/${shop.id}/products/import/preview`, { csv: meta })).body;
  assert.deepEqual([m.format, m.ready, m.rows[0].priceKobo, m.rows[0].quantity], ["META", 1, 1_500_000, 1]);
  assert.equal((await api("POST", `/shops/${shop.id}/products/import/preview`, { csv: "foo,bar\n1,2" })).status, 400);

  // Photo → suggestion (test provider outside production).
  const sharp = require("sharp");
  const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#c33" } }).png().toBuffer();
  const form = new FormData();
  form.append("image", new Blob([png], { type: "image/png" }), "p.png");
  const owner = await prisma.user.findUnique({ where: { phone: PHONES.a } });
  const res = await fetch(`${server.base}/api/shops/${shop.id}/products/from-photo`, { method: "POST", headers: { Authorization: `Bearer ${signAccessToken(owner)}` }, body: form });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.suggestion.provider, "test");
  assert.equal(await prisma.product.count({ where: { shopId: shop.id, name: body.suggestion.name } }), 0, "nothing saved");

  // Price freshness: changes and confirmations move priceUpdatedAt; other edits don't.
  const old = new Date(Date.now() - 40 * DAY_MS);
  await prisma.$executeRaw`UPDATE "Product" SET "priceUpdatedAt" = ${old} WHERE id = ${milk.id}`;
  await prisma.product.update({ where: { id: milk.id }, data: { quantity: 9 } });
  assert.equal((await prisma.product.findUnique({ where: { id: milk.id } })).priceUpdatedAt.getTime(), old.getTime());
  assert.deepEqual((await api("GET", `/shops/${shop.id}/products/stale-prices`)).body.products.map((p) => p.name), ["Zz Milk"]);
  await api("PATCH", `/shops/${shop.id}/products/${milk.id}`, { priceKobo: 160_000 });
  assert.ok((await prisma.product.findUnique({ where: { id: milk.id } })).priceUpdatedAt > old);
  await prisma.$executeRaw`UPDATE "Product" SET "priceUpdatedAt" = ${old} WHERE id = ${milk.id}`;
  await api("POST", `/shops/${shop.id}/products/${milk.id}/confirm-price`);
  assert.equal((await api("GET", `/shops/${shop.id}/products/stale-prices`)).body.products.length, 0);
});

test("phase 5: search demand by area and Ask the market", async (t) => {
  if (!(await ready(t))) return;
  const { server, api, shop } = await setup(t);
  const demand = require("../src/modules/stats/demand.service");
  await prisma.product.create({ data: { shopId: shop.id, name: "Zzp5 Generator Plug", priceKobo: 300_000, quantity: 5 } });
  // Searched 3 times nearby (shows), once elsewhere (doesn't).
  const day = watDate();
  await prisma.searchAreaStat.createMany({
    data: [
      { day: new Date(`${day}T00:00:00Z`), cell: demand.cellOf(PIN.latitude, PIN.longitude), term: "zzp5 generator plug", count: 4, zeroCount: 0 },
      { day: new Date(`${day}T00:00:00Z`), cell: demand.cellOf(PIN.latitude + 0.02, PIN.longitude), term: "zzp5 solar panel", count: 2, zeroCount: 2 },
      { day: new Date(`${day}T00:00:00Z`), cell: demand.cellOf(PIN.latitude + 0.02, PIN.longitude + 0.02), term: "zzp5 solar panel", count: 1, zeroCount: 1 },
      { day: new Date(`${day}T00:00:00Z`), cell: demand.cellOf(6.9, 7.4), term: "zzp5 far away", count: 9, zeroCount: 0 },
    ],
  });
  const d = (await api("GET", `/shops/${shop.id}/demand`)).body;
  const ours = d.terms.filter((x) => x.term.startsWith("zzp5"));
  assert.deepEqual(ours.map((x) => [x.term, x.searches, x.youSell]), [["zzp5 generator plug", 4, true], ["zzp5 solar panel", 3, false]]);

  // A buyer asks; the matching shop answers; only told shops can see it.
  const buyer = await prisma.user.create({ data: { phone: PHONES.c, name: "Ngozi" } });
  const b = client(server, buyer);
  const other = await prisma.user.create({ data: { phone: PHONES.d, name: "Other" } });
  const otherShop = (await client(server, other)("POST", "/shops", { name: "Zz Other", phone: "08000099954", type: "PHYSICAL", ...PIN })).body.shop;
  const asked = await b("POST", "/me/market", { text: "generator plug", latitude: PIN.latitude, longitude: PIN.longitude, area: "Ogui" });
  assert.equal(asked.status, 201, JSON.stringify(asked.body));
  assert.ok(asked.body.notified >= 1);
  assert.ok(await prisma.marketRequestShop.findUnique({ where: { requestId_shopId: { requestId: asked.body.id, shopId: shop.id } } }));
  assert.equal((await client(server, other)("GET", `/shops/${otherShop.id}/market-requests/${asked.body.id}`)).status, 404, "not told, can't see");
  const reply = await api("POST", `/shops/${shop.id}/market-requests/${asked.body.id}/respond`, { message: "We have it", priceKobo: 280_000 });
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  assert.equal((await api("POST", `/shops/${shop.id}/market-requests/${asked.body.id}/respond`, { message: "Again" })).status, 409);
  const mine = (await b("GET", `/me/market/${asked.body.id}`)).body.request;
  assert.deepEqual([mine.responses.length, mine.responses[0].shop.name, mine.responses[0].priceKobo], [1, "Zz Phase Five", 280_000]);
  const inbox = (await b("GET", "/notifications?scope=buyer")).body.notifications;
  assert.ok(inbox.some((n) => n.type === "market.reply"), "buyer inbox shows replies");
  await b("POST", `/me/market/${asked.body.id}/close`);
  assert.equal((await client(server, other)("POST", `/shops/${otherShop.id}/market-requests/${asked.body.id}/respond`, { message: "x" })).status, 404);
});

test("phase 5: referrals and field agents qualify only on real trading", async (t) => {
  if (!(await ready(t))) return;
  const { server, owner, api } = await setup(t);
  const referrals = require("../src/modules/growth/referral.service");
  const agents = require("../src/modules/growth/agent.service");
  const info = (await api("GET", "/me/referral")).body;
  assert.match(info.code, /^[A-Z2-9]{6}$/);
  assert.equal((await api("GET", "/me/referral")).body.code, info.code, "stable");
  assert.equal((await api("POST", "/me/referral/claim", { code: info.code })).status, 400, "not your own");

  const newbie = await prisma.user.create({ data: { phone: PHONES.c, name: "Emeka Nwosu" } });
  const n = client(server, newbie);
  assert.equal((await n("POST", "/me/referral/claim", { code: "ZZZZZZ" })).status, 404);
  assert.equal((await n("POST", "/me/referral/claim", { code: info.code.toLowerCase() })).status, 200);
  assert.equal((await n("POST", "/me/referral/claim", { code: info.code })).status, 409, "once");
  const nShop = (await n("POST", "/shops", { name: "Zz Newbie", phone: "08000099953", type: "ONLINE", inviteCode: info.code })).body.shop;
  assert.ok(nShop, "already counted from the link: the code at setup is fine");

  // The invite code typed in at shop setup.
  const typed = await prisma.user.create({ data: { phone: PHONES.f, name: "Chika Obi" } });
  const tc = client(server, typed);
  const bad = await tc("POST", "/shops", { name: "Zz Typed", phone: "08000099962", type: "ONLINE", inviteCode: "ZZZZZZ" });
  assert.deepEqual([bad.status, bad.body.code], [404, "INVITE_CODE"]);
  assert.equal(await prisma.shop.count({ where: { ownerId: typed.id } }), 0, "no half-made shop");
  assert.equal((await tc("POST", "/shops", { name: "Zz Typed", phone: "08000099962", type: "ONLINE", inviteCode: ` ${info.code.toLowerCase()} ` })).status, 201);
  assert.equal((await prisma.referral.findUnique({ where: { referredUserId: typed.id } })).referrerId, owner.id);
  // 10 sales in one day don't qualify; spread over 3 days they do.
  for (let i = 0; i < 10; i++) await paidSale(nShop.id, newbie.id, { number: 100 + i });
  await referrals.runReferrals();
  assert.equal((await prisma.referral.findUnique({ where: { referredUserId: newbie.id } })).status, "PENDING");
  await prisma.invoice.updateMany({ where: { shopId: nShop.id, number: { in: [100, 101] } }, data: { paidAt: new Date(Date.now() - 2 * DAY_MS) } });
  await prisma.invoice.updateMany({ where: { shopId: nShop.id, number: { in: [102, 103] } }, data: { paidAt: new Date(Date.now() - 4 * DAY_MS) } });
  await referrals.runReferrals();
  const ref = await prisma.referral.findUnique({ where: { referredUserId: newbie.id } });
  assert.deepEqual([ref.status, ref.rewardMonths], ["QUALIFIED", 1]);
  assert.equal((await api("GET", "/me/referral")).body.monthsEarned, 1);

  // Agents: only agents can onboard; the trader's code is their consent.
  const agentUser = await prisma.user.create({ data: { phone: PHONES.d, name: "Agent Uche" } });
  const ag = client(server, agentUser);
  assert.equal((await ag("POST", "/agent/onboard/code", { ownerPhone: "08000099955" })).status, 403);
  const admin = await prisma.user.update({ where: { id: owner.id }, data: { role: "ADMIN" } });
  const ad = client(server, admin);
  assert.equal((await ad("PUT", "/admin/agents", { phone: "08000099954", commissionKobo: 200_000, area: "Ogbete" })).status, 200);
  assert.equal((await ag("POST", "/agent/onboard/code", { ownerPhone: "08000099954" })).status, 400, "not the agent's own number");
  assert.equal((await ag("POST", "/agent/onboard/code", { ownerPhone: "08000099955" })).status, 200);
  const { generateCode, hashCode } = require("../src/modules/auth/otp.service");
  const code = generateCode();
  await prisma.otpCode.updateMany({ where: { phone: PHONES.e, consumedAt: null }, data: { codeHash: hashCode(PHONES.e, code) } });
  const shopBody = { name: "Zz Agent Shop", phone: "08000099955", type: "PHYSICAL", ...PIN, area: "Ogbete" };
  assert.equal((await ag("POST", "/agent/onboard", { ownerPhone: "08000099955", ownerName: "Mama Nkechi", code: "000000", shop: shopBody })).status, 400, "wrong code");
  const made = await ag("POST", "/agent/onboard", { ownerPhone: "08000099955", ownerName: "Mama Nkechi", code, shop: shopBody });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const aShop = await prisma.shop.findUnique({ where: { id: made.body.shop.id }, include: { owner: true } });
  assert.deepEqual([aShop.agentId, aShop.owner.phone, aShop.owner.name], [agentUser.id, PHONES.e, "Mama Nkechi"]);

  for (let i = 0; i < 10; i++) await paidSale(aShop.id, aShop.ownerId, { number: 200 + i, at: new Date(Date.now() - (i % 3) * DAY_MS) });
  await agents.runCommissions();
  await agents.runCommissions();
  const me = (await ag("GET", "/agent/me")).body;
  assert.deepEqual([me.totals.shops, me.totals.qualified, me.totals.owedKobo], [1, 1, 200_000]);
  assert.equal((await ad("POST", `/admin/agents/${agentUser.id}/pay`)).body.paid, 1);
  const list = (await ad("GET", "/admin/agents")).body.agents.find((a) => a.userId === agentUser.id);
  assert.deepEqual([list.owedKobo, list.paidKobo], [0, 200_000]);
});

test("reports overview: day-by-day money, the period before, and no profit for staff", async (t) => {
  if (!(await ready(t))) return;
  const { server, owner, api, shop } = await setup(t);
  const today = watDate();
  const lastWeek = new Date(watDateStart(today).getTime() - 7 * DAY_MS + 10 * 3600_000);
  await paidSale(shop.id, owner.id, { number: 9101, kobo: 250_000 });
  await paidSale(shop.id, owner.id, { number: 9102, kobo: 100_000, at: lastWeek });
  await prisma.expense.create({ data: { shopId: shop.id, category: "RENT", amountKobo: 50_000, method: "CASH" } });

  const from = watDate(new Date(watDateStart(today).getTime() - 2 * DAY_MS + DAY_MS / 2));
  const res = await api("GET", `/shops/${shop.id}/reports/overview?from=${from}&to=${today}`);
  assert.equal(res.status, 200);
  const o = res.body;
  assert.equal(o.days, 3);
  assert.equal(o.series.length, 3, "every day, even empty ones");
  assert.equal(o.series.at(-1).day, today);
  assert.equal(o.totals.salesKobo, 250_000);
  assert.equal(o.totals.expensesKobo, 50_000);
  assert.equal(o.withCost, true);
  assert.equal(o.totals.profitKobo, 200_000, "no cost prices, so sales less expenses");
  assert.equal(o.hours.length, 24);
  assert.deepEqual(o.expenses, [{ category: "RENT", kobo: 50_000 }]);

  // The 7-day window holds last week's sale in the period before.
  const week = (await api("GET", `/shops/${shop.id}/reports/overview?from=${watDate(new Date(watDateStart(today).getTime() - 6 * DAY_MS + DAY_MS / 2))}&to=${today}`)).body;
  assert.equal(week.previous.salesKobo, 100_000);

  assert.equal((await api("GET", `/shops/${shop.id}/reports/overview?from=${today}&to=${from}`)).status, 400, "end before start");

  const staff = await prisma.user.create({ data: { phone: PHONES.c, name: "Chika" } });
  await prisma.shopMember.create({ data: { shopId: shop.id, userId: staff.id, phone: PHONES.c, name: "Chika", role: "MANAGER", status: "ACTIVE" } });
  const asManager = await client(server, staff)("GET", `/shops/${shop.id}/reports/overview?from=${from}&to=${today}`);
  assert.equal(asManager.status, 200);
  assert.equal(asManager.body.withCost, can("MANAGER", "product.cost"));
  if (!asManager.body.withCost) assert.equal(asManager.body.totals.profitKobo, undefined);
  const salesStaff = await prisma.user.create({ data: { phone: PHONES.d, name: "Dayo" } });
  await prisma.shopMember.create({ data: { shopId: shop.id, userId: salesStaff.id, phone: PHONES.d, name: "Dayo", role: "STAFF", status: "ACTIVE" } });
  assert.equal((await client(server, salesStaff)("GET", `/shops/${shop.id}/reports/overview`)).status, 403);
});
