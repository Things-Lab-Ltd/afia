// End-to-end Phase 2 checks over HTTP against the real database. Skipped when it isn't reachable.
require("dotenv").config({ quiet: true });
const { startServer } = require("./helpers");
const test = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../src/config/prismaClient");
const { signAccessToken } = require("../src/modules/auth/token.service");

const PHONES = { owner: "+2348000099911", staff: "+2348000099912", manager: "+2348000099913" };

const cleanup = async () => {
  const users = await prisma.user.findMany({ where: { phone: { in: Object.values(PHONES) } }, select: { id: true } });
  const shops = await prisma.shop.findMany({ where: { ownerId: { in: users.map((u) => u.id) } }, select: { id: true } });
  const shopIds = shops.map((s) => s.id);
  await prisma.$transaction([
    prisma.$executeRaw`SET LOCAL session_replication_role = replica`,
    prisma.activityLog.deleteMany({ where: { OR: [{ shopId: { in: shopIds } }, { actorId: { in: users.map((u) => u.id) } }] } }),
  ]);
  await prisma.digestRun.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.dayClose.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.expense.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.purchase.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.supplier.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.stockMovement.deleteMany({ where: { product: { shopId: { in: shopIds } } } });
  await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
  await prisma.user.deleteMany({ where: { phone: { in: Object.values(PHONES) } } });
};

test("phase 2: staff limits and approvals", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "ApprovalRequest" LIMIT 1`;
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
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Chidi", email: "p2-staff@afia.test", emailVerifiedAt: new Date() } });
  const manager = await prisma.user.create({ data: { phone: PHONES.manager, name: "Ngozi", email: "p2-manager@afia.test", emailVerifiedAt: new Date() } });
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
  const staffApi = as(staff);
  const managerApi = as(manager);

  const shop = (await ownerApi("POST", "/shops", { name: "Ada Fabrics", phone: "08000099911", type: "ONLINE" })).body.shop;
  assert.equal(shop.staffMaxDiscountBps, 0);
  await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Chidi", email: "p2-staff@afia.test", role: "STAFF" });
  await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Ngozi", email: "p2-manager@afia.test", role: "MANAGER" });

  const product = (
    await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Lace", priceKobo: 1_000_000, minPriceKobo: 900_000, quantity: 10 })
  ).body.product;
  assert.equal(product.minPriceKobo, 900_000);

  // Minimum price is hidden from staff and they can't set it.
  const seen = (await staffApi("GET", `/shops/${shop.id}/products/${product.id}`)).body.product;
  assert.equal(seen.minPriceKobo, undefined);
  assert.equal(seen.costKobo, undefined);

  // Rules: only the owner sets them; range enforced.
  assert.equal((await managerApi("PUT", `/shops/${shop.id}/staff-rules`, { staffMaxDiscountBps: 500 })).status, 403);
  assert.equal((await ownerApi("PUT", `/shops/${shop.id}/staff-rules`, { staffMaxDiscountBps: 10_001 })).status, 400);
  assert.equal((await ownerApi("PUT", `/shops/${shop.id}/staff-rules`, { staffMaxDiscountBps: 500 })).body.shop.staffMaxDiscountBps, 500);

  const sale = (extra) => ({ items: [{ productId: product.id, quantity: 2 }], paid: { method: "CASH" }, ...extra });

  // Within 5%: fine. Over: refused with a code the app can act on.
  assert.equal((await staffApi("POST", `/shops/${shop.id}/invoices`, sale({ discountKobo: 100_000 }))).status, 201);
  const over = await staffApi("POST", `/shops/${shop.id}/invoices`, sale({ discountKobo: 300_000 }));
  assert.equal(over.status, 403);
  assert.equal(over.body.code, "APPROVAL_REQUIRED");
  // Under the minimum price.
  const low = await staffApi("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: product.id, quantity: 1, unitPriceKobo: 850_000 }] });
  assert.equal(low.body.code, "APPROVAL_REQUIRED");
  // Managers aren't limited.
  assert.equal((await managerApi("POST", `/shops/${shop.id}/invoices`, sale({ discountKobo: 300_000 }))).status, 201);

  // A sale that doesn't need approval can't be sent as a request.
  assert.equal((await staffApi("POST", `/shops/${shop.id}/approvals`, { type: "SALE", sale: sale() })).status, 400);

  // Request → approve: the invoice is the staff member's, marked approved by the owner.
  const req1 = await staffApi("POST", `/shops/${shop.id}/approvals`, {
    type: "SALE",
    sale: sale({ discountKobo: 300_000, customer: { name: "Mrs Obi", phone: "08031234567" } }),
    note: "Regular customer",
  });
  assert.equal(req1.status, 201);
  assert.equal(req1.body.request.status, "PENDING");
  assert.equal((await staffApi("POST", `/shops/${shop.id}/approvals/${req1.body.request.id}/approve`, {})).status, 403);
  const list = (await ownerApi("GET", `/shops/${shop.id}/approvals?status=PENDING`)).body;
  assert.equal(list.pending, 1);

  const stockBefore = (await prisma.product.findUnique({ where: { id: product.id } })).quantity;
  // Two approvers at once: exactly one wins.
  const [a, b] = await Promise.all([
    ownerApi("POST", `/shops/${shop.id}/approvals/${req1.body.request.id}/approve`, {}),
    managerApi("POST", `/shops/${shop.id}/approvals/${req1.body.request.id}/approve`, {}),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const approved = (a.status === 200 ? a : b).body.request;
  assert.equal(approved.status, "APPROVED");
  const inv = await prisma.invoice.findUnique({ where: { id: approved.invoice.id } });
  assert.equal(inv.createdById, staff.id);
  assert.equal(inv.paidById, staff.id);
  assert.ok([owner.id, manager.id].includes(inv.approvedById));
  assert.equal(inv.status, "PAID");
  assert.equal(inv.customerPhone, "+2348031234567");
  assert.equal((await prisma.product.findUnique({ where: { id: product.id } })).quantity, stockBefore - 2, "stock taken once");

  // Reject needs a reason; requester sees the outcome.
  const req2 = (await staffApi("POST", `/shops/${shop.id}/approvals`, { type: "SALE", sale: sale({ discountKobo: 400_000 }) })).body.request;
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/approvals/${req2.id}/reject`, {})).status, 400);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/approvals/${req2.id}/reject`, { note: "Too much" })).body.request.status, "REJECTED");
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/approvals/${req2.id}/approve`, {})).status, 409);

  // Cancel request: staff can't cancel directly; one pending request per invoice; approval returns stock.
  const mySale = (await staffApi("POST", `/shops/${shop.id}/invoices`, sale())).body.invoice;
  assert.equal((await staffApi("POST", `/shops/${shop.id}/invoices/${mySale.id}/cancel`)).status, 403);
  const cancelReq = await staffApi("POST", `/shops/${shop.id}/approvals`, { type: "CANCEL_SALE", invoiceId: mySale.id, note: "Customer returned it" });
  assert.equal(cancelReq.status, 201);
  const dup = await staffApi("POST", `/shops/${shop.id}/approvals`, { type: "CANCEL_SALE", invoiceId: mySale.id, note: "Again" });
  assert.equal(dup.status, 409);
  const beforeCancel = (await prisma.product.findUnique({ where: { id: product.id } })).quantity;
  await managerApi("POST", `/shops/${shop.id}/approvals/${cancelReq.body.request.id}/approve`, {});
  assert.equal((await prisma.invoice.findUnique({ where: { id: mySale.id } })).status, "CANCELLED");
  assert.equal((await prisma.product.findUnique({ where: { id: product.id } })).quantity, beforeCancel + 2);

  // Staff can't ask to cancel someone else's sale.
  const ownerSale = (await ownerApi("POST", `/shops/${shop.id}/invoices`, sale())).body.invoice;
  assert.equal((await staffApi("POST", `/shops/${shop.id}/approvals`, { type: "CANCEL_SALE", invoiceId: ownerSale.id, note: "x x x" })).status, 404);

  // Stock change request, then withdraw.
  const stockReq = (
    await staffApi("POST", `/shops/${shop.id}/approvals`, {
      type: "STOCK_CHANGE",
      productId: product.id,
      stock: { change: -1, reason: "ADJUSTMENT" },
      note: "One roll damaged",
    })
  ).body.request;
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/approvals/${stockReq.id}/withdraw`)).status, 404, "only the requester withdraws");
  assert.equal((await staffApi("POST", `/shops/${shop.id}/approvals/${stockReq.id}/withdraw`)).body.request.status, "WITHDRAWN");
  const stockReq2 = (
    await staffApi("POST", `/shops/${shop.id}/approvals`, {
      type: "STOCK_CHANGE",
      productId: product.id,
      stock: { change: -1, reason: "ADJUSTMENT" },
      note: "One roll damaged",
    })
  ).body.request;
  const beforeStock = (await prisma.product.findUnique({ where: { id: product.id } })).quantity;
  await ownerApi("POST", `/shops/${shop.id}/approvals/${stockReq2.id}/approve`, {});
  assert.equal((await prisma.product.findUnique({ where: { id: product.id } })).quantity, beforeStock - 1);

  // Staff see only their own requests; the activity log has the trail.
  const mine = (await staffApi("GET", `/shops/${shop.id}/approvals`)).body.requests;
  assert.ok(mine.every((r) => r.requestedBy.id === staff.id));
  const trail = (await ownerApi("GET", `/shops/${shop.id}/activity?action=approval`)).body.activity.map((a) => a.action);
  for (const action of ["approval.requested", "approval.approved", "approval.rejected", "approval.withdrawn"]) {
    assert.ok(trail.includes(action), `${action} logged`);
  }
});

test("phase 2: notifications inbox and live stream", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "Notification" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  const bus = require("../src/modules/realtime/bus");
  const { notify } = require("../src/modules/notifications/notification.service");
  await cleanup();
  await bus.start();
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await bus.stop();
    await cleanup();
  });

  const owner = await prisma.user.create({ data: { phone: PHONES.owner, name: "Ada" } });
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Chidi", email: "p2-staff@afia.test", emailVerifiedAt: new Date() } });
  const token = (u) => `Bearer ${signAccessToken(u)}`;
  const call = async (user, method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: token(user) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };

  // Open the owner's live stream and collect events.
  const controller = new AbortController();
  const events = [];
  const streamRes = await fetch(`${server.base}/api/stream`, { headers: { Authorization: token(owner) }, signal: controller.signal });
  assert.equal(streamRes.status, 200);
  assert.match(streamRes.headers.get("content-type"), /text\/event-stream/);
  const reader = streamRes.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const pump = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buffer += decoder.decode(value, { stream: true });
        let i;
        while ((i = buffer.indexOf("\n\n")) >= 0) {
          const chunk = buffer.slice(0, i);
          buffer = buffer.slice(i + 2);
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (line) events.push(JSON.parse(line.slice(6)));
        }
      }
    } catch {
      // aborted
    }
  })();
  const waitFor = async (pred, ms = 3000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const hit = events.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 25));
    }
    return null;
  };
  assert.ok(await waitFor((e) => e.type === "ready"), "stream says ready");

  // A rolled-back transaction delivers nothing.
  await prisma
    .$transaction(async (tx) => {
      await notify(tx, { userIds: [owner.id], type: "test.rollback", title: "Should not arrive", body: "x" });
      throw new Error("rollback");
    })
    .catch(() => {});

  // Staff asks for approval: the owner's open app hears it after commit.
  const shop = (await call(owner, "POST", "/shops", { name: "Ada Bags", phone: "08000099911", type: "ONLINE" })).body.shop;
  await call(owner, "POST", `/shops/${shop.id}/members`, { name: "Chidi", email: "p2-staff@afia.test", role: "STAFF" });
  const product = (await call(owner, "POST", `/shops/${shop.id}/products`, { name: "Tote", priceKobo: 500_000, quantity: 5 })).body.product;
  const req = await call(staff, "POST", `/shops/${shop.id}/approvals`, {
    type: "STOCK_CHANGE",
    productId: product.id,
    stock: { change: -1, reason: "ADJUSTMENT" },
    note: "Torn handle",
  });
  assert.equal(req.status, 201);
  const live = await waitFor((e) => e.type === "notification" && e.notification.type === "approval.requested");
  assert.ok(live, "live notification arrived");
  assert.match(live.notification.title, /Chidi/);
  assert.ok(!events.some((e) => e.notification?.type === "test.rollback"), "rolled-back notification never sent");

  // Inbox: unread count, list, mark read (own only).
  assert.equal((await call(owner, "GET", "/notifications/unread-count")).body.unread, 1);
  const inbox = (await call(owner, "GET", "/notifications")).body.notifications;
  assert.equal(inbox[0].url, "/dashboard/approvals");
  assert.equal((await call(staff, "POST", "/notifications/read", { ids: [inbox[0].id] })).body.marked, 0, "can't mark someone else's");
  assert.equal((await call(owner, "POST", "/notifications/read", { ids: [inbox[0].id] })).body.unread, 0);

  // Decision notifies the requester.
  await call(owner, "POST", `/shops/${shop.id}/approvals/${req.body.request.id}/approve`, {});
  const staffInbox = (await call(staff, "GET", "/notifications?unread=1")).body.notifications;
  assert.equal(staffInbox[0].type, "approval.approved");

  // Push endpoints: off without VAPID keys; only https endpoints accepted.
  assert.equal((await call(owner, "GET", "/notifications/push/key")).body.publicKey, null);
  const bad = await call(owner, "POST", "/notifications/push/subscriptions", { endpoint: "http://10.0.0.1/x", keys: { p256dh: "a", auth: "b" } });
  assert.equal(bad.status, 400);

  // Streams need a token.
  assert.equal((await fetch(`${server.base}/api/stream`)).status, 401);

  controller.abort();
  await pump;
});

test("phase 2: sale alerts, settings and summaries", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "NotificationPreference" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  const { runDigests } = require("../src/modules/notifications/digest");
  const { periodStarts } = require("../src/utils/time");
  await cleanup();
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });

  const owner = await prisma.user.create({ data: { phone: PHONES.owner, name: "Ada" } });
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Chidi", email: "p2-staff@afia.test", emailVerifiedAt: new Date() } });
  const manager = await prisma.user.create({ data: { phone: PHONES.manager, name: "Ngozi", email: "p2-manager@afia.test", emailVerifiedAt: new Date() } });
  const call = (user) => async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(user)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const ownerApi = call(owner);
  const staffApi = call(staff);
  const managerApi = call(manager);
  const inbox = async (user, type) =>
    prisma.notification.findMany({ where: { userId: user.id, ...(type && { type }) }, orderBy: { createdAt: "desc" } });

  const shop = (await ownerApi("POST", "/shops", { name: "Ada Phones", phone: "08000099911", type: "ONLINE" })).body.shop;
  await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Chidi", email: "p2-staff@afia.test", role: "STAFF" });
  await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Ngozi", email: "p2-manager@afia.test", role: "MANAGER" });
  const product = (await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Charger", priceKobo: 500_000, quantity: 50 })).body.product;
  const sell = (api, qty = 1) =>
    api("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: product.id, quantity: qty }], paid: { method: "CASH" } });

  // Defaults: every sale by someone else.
  const defaults = (await ownerApi("GET", `/shops/${shop.id}/notification-settings`)).body.settings;
  assert.deepEqual([defaults.saleMode, defaults.receivesSales, defaults.receivesApprovals], ["EVERY", true, true]);
  const staffSettings = (await staffApi("GET", `/shops/${shop.id}/notification-settings`)).body.settings;
  assert.equal(staffSettings.receivesSales, false);
  assert.equal((await staffApi("PUT", `/shops/${shop.id}/notification-settings`, { saleMode: "EVERY" })).status, 403);

  await sell(staffApi);
  assert.equal((await inbox(owner, "sale.paid")).length, 1, "owner hears about staff sale");
  assert.equal((await inbox(manager, "sale.paid")).length, 1, "manager too");
  assert.equal((await inbox(staff, "sale.paid")).length, 0, "staff don't get sale alerts");
  await sell(ownerApi);
  assert.equal((await inbox(owner, "sale.paid")).length, 1, "no alert for your own sale");
  assert.equal((await inbox(manager, "sale.paid")).length, 2);

  // Over an amount: only big sales.
  assert.equal((await ownerApi("PUT", `/shops/${shop.id}/notification-settings`, { saleMode: "OVER_AMOUNT" })).status, 400);
  await ownerApi("PUT", `/shops/${shop.id}/notification-settings`, { saleMode: "OVER_AMOUNT", saleMinKobo: 1_000_000 });
  await sell(staffApi, 1); // ₦5,000
  await sell(staffApi, 3); // ₦15,000
  const big = await inbox(owner, "sale.paid");
  assert.equal(big.length, 2);
  assert.match(big[0].title, /15,000/);

  // Cancelling a paid sale alerts unless alerts are off.
  const toCancel = (await sell(staffApi)).body.invoice;
  await managerApi("POST", `/shops/${shop.id}/invoices/${toCancel.id}/cancel`);
  assert.equal((await inbox(owner, "sale.cancelled")).length, 1);

  // Approval alerts can be turned off.
  await managerApi("PUT", `/shops/${shop.id}/notification-settings`, { saleMode: "OFF", approvals: false });
  await staffApi("POST", `/shops/${shop.id}/approvals`, {
    type: "STOCK_CHANGE",
    productId: product.id,
    stock: { change: -1, reason: "ADJUSTMENT" },
    note: "Broken",
  });
  assert.equal((await inbox(owner, "approval.requested")).length, 1);
  assert.equal((await inbox(manager, "approval.requested")).length, 0);

  // Hourly summary: sent once for the last hour, whichever server runs it.
  await ownerApi("PUT", `/shops/${shop.id}/notification-settings`, { saleMode: "HOURLY" });
  const nextHour = new Date(Date.now() + 60 * 60 * 1000);
  await Promise.all([runDigests(nextHour), runDigests(nextHour)]);
  await runDigests(nextHour);
  const hourly = await inbox(owner, "sales.hourly");
  assert.equal(hourly.length, 1, "exactly one hourly summary");
  assert.match(hourly[0].title, /last hour/);

  // Evening summary at the chosen hour (Enugu time), once.
  await ownerApi("PUT", `/shops/${shop.id}/notification-settings`, { saleMode: "EVENING", eveningHour: 21 });
  const nineThirty = new Date(periodStarts().today.getTime() + 21.5 * 60 * 60 * 1000);
  await runDigests(nineThirty);
  await runDigests(nineThirty);
  assert.equal((await inbox(owner, "sales.today")).length + (await inbox(owner, "sales.evening")).length, 1);
  // Not at another hour.
  await ownerApi("PUT", `/shops/${shop.id}/notification-settings`, { saleMode: "EVENING", eveningHour: 18 });
  await runDigests(new Date(periodStarts().today.getTime() + 22.5 * 60 * 60 * 1000));
  assert.equal((await inbox(owner, "sales.evening")).length, 1);

});

test("phase 2: close of day and transfer confirmation", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "DayClose" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  const { watDate, watDateStart, DAY_MS } = require("../src/utils/time");
  await cleanup();
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await cleanup();
  });

  const owner = await prisma.user.create({ data: { phone: PHONES.owner, name: "Ada" } });
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Chidi", email: "p2-staff@afia.test", emailVerifiedAt: new Date() } });
  const call = (user) => async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(user)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const ownerApi = call(owner);
  const staffApi = call(staff);
  const shop = (await ownerApi("POST", "/shops", { name: "Ada Mart", phone: "08000099911", type: "ONLINE" })).body.shop;
  await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Chidi", email: "p2-staff@afia.test", role: "STAFF" });
  const p = (await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Rice", priceKobo: 100_000, quantity: 100 })).body.product;
  const sell = (api, qty, method) =>
    api("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: p.id, quantity: qty }], paid: { method } });

  await sell(staffApi, 3, "CASH"); // ₦3,000 cash
  const transfer = (await sell(staffApi, 2, "TRANSFER")).body.invoice; // ₦2,000 transfer
  await sell(staffApi, 1, "POS");
  const sameDay = (await sell(staffApi, 5, "CASH")).body.invoice; // paid and cancelled today: nets out
  await ownerApi("POST", `/shops/${shop.id}/invoices/${sameDay.id}/cancel`);

  // A cash sale from yesterday cancelled today is a refund out of today's drawer.
  const old = (await sell(ownerApi, 1, "CASH")).body.invoice;
  const yesterday = new Date(watDateStart(watDate()).getTime() - DAY_MS / 2);
  await prisma.invoice.update({ where: { id: old.id }, data: { paidAt: yesterday } });
  await prisma.invoicePayment.updateMany({ where: { invoiceId: old.id }, data: { receivedAt: yesterday } });
  await ownerApi("POST", `/shops/${shop.id}/invoices/${old.id}/cancel`);

  // Owner sees expected figures; staff count blind.
  const preview = (await ownerApi("GET", `/shops/${shop.id}/day-close`)).body;
  assert.deepEqual(
    [preview.expected.cashSalesKobo, preview.expected.cashRefundsKobo, preview.expected.transferKobo, preview.expected.posKobo],
    // Cash in: ₦3,000 + ₦5,000 (the same-day one). Cash out: ₦5,000 + ₦1,000. Net ₦2,000 either way.
    [800_000, 600_000, 200_000, 100_000]
  );
  assert.equal(preview.expected.unconfirmedTransfers, 1);
  const staffPreview = (await staffApi("GET", `/shops/${shop.id}/day-close`)).body;
  assert.equal(staffPreview.expected, null);

  // Expected cash = ₦500 float + ₦3,000 sales − ₦1,000 refund = ₦2,500. Staff count ₦2,000.
  const closed = await staffApi("POST", `/shops/${shop.id}/day-close`, { openingCashKobo: 50_000, countedCashKobo: 200_000 });
  assert.equal(closed.status, 201);
  assert.equal(closed.body.close.differenceKobo, undefined, "staff don't see the difference");
  const saved = await prisma.dayClose.findFirst({ where: { shopId: shop.id } });
  assert.equal(Number(saved.expectedCashKobo), 250_000);
  assert.equal(Number(saved.differenceKobo), -50_000);
  const alert = await prisma.notification.findFirst({ where: { userId: owner.id, type: "day.closed" } });
  assert.match(alert.title, /500 short/);

  // Staff can't recount; owner can, and it's logged.
  assert.equal((await staffApi("POST", `/shops/${shop.id}/day-close`, { countedCashKobo: 250_000 })).status, 409);
  const recount = await ownerApi("POST", `/shops/${shop.id}/day-close`, { openingCashKobo: 50_000, countedCashKobo: 250_000 });
  assert.equal(recount.body.close.differenceKobo, 0);
  const log = (await ownerApi("GET", `/shops/${shop.id}/activity?action=day`)).body.activity.map((a) => a.action);
  assert.deepEqual(log.sort(), ["day.closed", "day.recounted"]);

  // Dates: not the future, not too far back.
  const tomorrow = watDate(new Date(Date.now() + DAY_MS));
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/day-close`, { date: tomorrow, countedCashKobo: 0 })).status, 400);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/day-close`, { date: "2026-02-30", countedCashKobo: 0 })).status, 400);
  assert.equal((await staffApi("GET", `/shops/${shop.id}/day-closes`)).status, 403);
  assert.equal((await ownerApi("GET", `/shops/${shop.id}/day-closes`)).body.closes.length, 1);

  // Transfers: staff can't confirm; owner confirms once; unconfirmed filter.
  const unconfirmed = (await ownerApi("GET", `/shops/${shop.id}/invoices?unconfirmed=1`)).body.invoices;
  assert.deepEqual(unconfirmed.map((i) => i.id), [transfer.id]);
  assert.equal((await staffApi("POST", `/shops/${shop.id}/invoices/${transfer.id}/confirm-transfer`)).status, 403);
  const confirmed = await ownerApi("POST", `/shops/${shop.id}/invoices/${transfer.id}/confirm-transfer`);
  assert.equal(confirmed.body.invoice.transferConfirmedBy.id, owner.id);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/invoices/${transfer.id}/confirm-transfer`)).status, 409);
  assert.equal((await ownerApi("GET", `/shops/${shop.id}/invoices?unconfirmed=1`)).body.invoices.length, 0);
});

test("phase 2: stock counts, clock in/out, instant suspend", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "Shift" LIMIT 1`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }
  const bus = require("../src/modules/realtime/bus");
  await cleanup();
  await bus.start();
  const server = await startServer();
  t.after(async () => {
    await server.close();
    await bus.stop();
    await cleanup();
  });

  const owner = await prisma.user.create({ data: { phone: PHONES.owner, name: "Ada" } });
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Chidi", email: "p2-staff@afia.test", emailVerifiedAt: new Date() } });
  const call = (user) => async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(user)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const ownerApi = call(owner);
  const staffApi = call(staff);
  // Pin at Ogbete-ish coordinates.
  const shop = (await ownerApi("POST", "/shops", { name: "Ada Spare Parts", phone: "08000099911", latitude: 6.44, longitude: 7.5 })).body.shop;
  const member = (await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Chidi", email: "p2-staff@afia.test", role: "STAFF" })).body.member;
  const plug = (await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Spark plug", priceKobo: 200_000, quantity: 10 })).body.product;
  const tyre = (
    await ownerApi("POST", `/shops/${shop.id}/products`, {
      name: "Tyre",
      priceKobo: 5_000_000,
      variantOptions: [{ name: "Size", values: ["14", "15"] }],
      variants: [
        { name: "14", attributes: { Size: "14" }, quantity: 4 },
        { name: "15", attributes: { Size: "15" }, quantity: 6 },
      ],
    })
  ).body.product;
  const [t14] = tyre.variants;

  // Staff count blind; variants must be counted one by one.
  assert.equal((await staffApi("POST", `/shops/${shop.id}/stock-counts`, { lines: [{ productId: tyre.id, countedQty: 3 }] })).status, 400);
  assert.equal((await staffApi("POST", `/shops/${shop.id}/stock-counts`, { lines: [{ productId: plug.id, countedQty: 1 }], apply: true })).status, 403);
  const counted = await staffApi("POST", `/shops/${shop.id}/stock-counts`, {
    lines: [
      { productId: plug.id, countedQty: 7 },
      { productId: tyre.id, variantId: t14.id, countedQty: 4 },
    ],
    note: "Morning check",
  });
  assert.equal(counted.status, 201);
  assert.equal(counted.body.count.lines[0].expectedQty, undefined, "staff don't see expected");
  assert.equal(counted.body.count.differences, undefined);
  const note = await prisma.notification.findFirst({ where: { userId: owner.id, type: "stock.counted" } });
  assert.match(note.title, /1 difference/);

  // Two plugs sold after the count: applying moves stock by the counted difference (−3), keeping the sales.
  await staffApi("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: plug.id, quantity: 2 }], paid: { method: "CASH" } });
  assert.equal((await staffApi("POST", `/shops/${shop.id}/stock-counts/${counted.body.count.id}/apply`)).status, 403);
  const applied = await ownerApi("POST", `/shops/${shop.id}/stock-counts/${counted.body.count.id}/apply`);
  assert.equal(applied.body.count.status, "APPLIED");
  assert.equal((await prisma.product.findUnique({ where: { id: plug.id } })).quantity, 10 - 2 - 3);
  assert.equal((await prisma.stockMovement.findFirst({ where: { productId: plug.id, reason: "COUNT" } })).change, -3);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/stock-counts/${counted.body.count.id}/apply`)).status, 409, "applies once");

  // Owner can count and apply in one go.
  const direct = await ownerApi("POST", `/shops/${shop.id}/stock-counts`, { lines: [{ productId: tyre.id, variantId: t14.id, countedQty: 5 }], apply: true });
  assert.equal(direct.body.count.status, "APPLIED");
  assert.equal((await prisma.productVariant.findUnique({ where: { id: t14.id } })).quantity, 5);
  assert.equal((await prisma.product.findUnique({ where: { id: tyre.id } })).quantity, 11, "product total follows its variants");

  // Clock in near the shop: no flag. Twice: refused.
  const near = await staffApi("POST", `/shops/${shop.id}/shifts/clock-in`, { lat: 6.4401, lng: 7.5001, accuracyM: 20 });
  assert.equal(near.status, 201);
  assert.ok(near.body.shift.clockInDistanceM < 50);
  assert.equal((await staffApi("POST", `/shops/${shop.id}/shifts/clock-in`, {})).status, 409);
  assert.equal((await prisma.notification.count({ where: { userId: owner.id, type: "shift.flagged" } })), 0);
  const out = await staffApi("POST", `/shops/${shop.id}/shifts/clock-out`, {});
  assert.ok(out.body.shift.clockOutAt);
  // Far away: the owner is told.
  await staffApi("POST", `/shops/${shop.id}/shifts/clock-in`, { lat: 6.46, lng: 7.5, accuracyM: 30 });
  const flagged = await prisma.notification.findFirst({ where: { userId: owner.id, type: "shift.flagged" } });
  assert.match(flagged.title, /km from the shop/);
  assert.equal((await staffApi("GET", `/shops/${shop.id}/shifts`)).status, 403, "staff can't see everyone's shifts");
  assert.equal((await ownerApi("GET", `/shops/${shop.id}/shifts`)).body.shifts.length, 2);

  // Instant suspend: their open app hears it, their shift closes, and the next request fails.
  const controller = new AbortController();
  const events = [];
  const res = await fetch(`${server.base}/api/stream`, { headers: { Authorization: `Bearer ${signAccessToken(staff)}` }, signal: controller.signal });
  const reader = res.body.getReader();
  const pump = (async () => {
    const dec = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        for (const line of dec.decode(value).split("\n")) if (line.startsWith("data: ")) events.push(JSON.parse(line.slice(6)));
      }
    } catch {
      // aborted
    }
  })();
  await new Promise((r) => setTimeout(r, 200));
  await ownerApi("PATCH", `/shops/${shop.id}/members/${member.id}`, { status: "SUSPENDED" });
  const end = Date.now() + 3000;
  while (Date.now() < end && !events.some((e) => e.type === "access")) await new Promise((r) => setTimeout(r, 25));
  assert.ok(events.some((e) => e.type === "access" && e.shopId === shop.id), "access event delivered");
  const shift = await prisma.shift.findFirst({ where: { shopId: shop.id, userId: staff.id }, orderBy: { clockInAt: "desc" } });
  assert.equal(shift.closedReason, "access suspended");
  assert.equal((await staffApi("GET", `/shops/${shop.id}/products`)).status, 404);
  controller.abort();
  await pump;
});

test("phase 2: shared shop phone with PINs, staff board", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "ShopDevice" LIMIT 1`;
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
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Chidi", email: "p2-staff@afia.test", emailVerifiedAt: new Date() } });
  const request = async (method, path, { token, cookie, body } = {}) => {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(`${server.base}/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: res.headers.get("set-cookie") };
  };
  const ownerToken = signAccessToken(owner);
  const staffToken = signAccessToken(staff);
  const shop = (await request("POST", "/shops", { token: ownerToken, body: { name: "Ada Spare Parts", phone: "08000099911", type: "ONLINE" } })).body.shop;
  const other = (await request("POST", "/shops", { token: ownerToken, body: { name: "Ada Branch 2", phone: "08000099911", type: "ONLINE" } })).body.shop;
  const member = (await request("POST", `/shops/${shop.id}/members`, { token: ownerToken, body: { name: "Chidi", email: "p2-staff@afia.test", role: "STAFF" } })).body.member;
  const plug = (await request("POST", `/shops/${shop.id}/products`, { token: ownerToken, body: { name: "Spark plug", priceKobo: 200_000, quantity: 10 } })).body.product;

  // PINs: weak ones refused; each person sets their own.
  assert.equal((await request("PUT", `/shops/${shop.id}/my-pin`, { token: staffToken, body: { pin: "1234" } })).status, 400);
  assert.equal((await request("PUT", `/shops/${shop.id}/my-pin`, { token: staffToken, body: { pin: "4827" } })).status, 200);
  assert.equal((await request("PUT", `/shops/${shop.id}/my-pin`, { token: ownerToken, body: { pin: "9361" } })).status, 200);
  const stored = await prisma.shopPin.findUnique({ where: { shopId_userId: { shopId: shop.id, userId: staff.id } } });
  assert.ok(stored.pinHash.startsWith("scrypt$") && !stored.pinHash.includes("4827"));

  // Staff can't make a shop phone; the owner can, and the phone gets an httpOnly cookie.
  assert.equal((await request("POST", `/shops/${shop.id}/devices`, { token: staffToken, body: {} })).status, 403);
  const made = await request("POST", `/shops/${shop.id}/devices`, { token: ownerToken, body: { name: "Counter phone" } });
  assert.equal(made.status, 201);
  assert.match(made.setCookie, /afia_device=.+HttpOnly/i);
  const cookie = made.setCookie.split(";")[0];
  const secret = cookie.split("=")[1];
  assert.ok(!(await prisma.shopDevice.findFirst({ where: { secretHash: secret } })), "only the hash is stored");

  const info = await request("GET", "/device", { cookie });
  assert.equal(info.body.shop.id, shop.id);
  assert.deepEqual(info.body.people.map((p) => p.name).sort(), ["Ada", "Chidi"]);
  assert.equal((await request("GET", "/device", { cookie: "afia_device=not-a-real-secret-at-all-xx" })).status, 404);

  // Unlock with a PIN: the session is held to this shop and can't change access settings.
  assert.equal((await request("POST", "/device/unlock", { cookie, body: { userId: staff.id, pin: "9361" } })).status, 401);
  const unlocked = await request("POST", "/device/unlock", { cookie, body: { userId: staff.id, pin: "4827" } });
  assert.equal(unlocked.status, 200);
  const deviceToken = unlocked.body.accessToken;
  const sold = await request("POST", `/shops/${shop.id}/invoices`, { token: deviceToken, body: { items: [{ productId: plug.id, quantity: 2 }], paid: { method: "CASH" } } });
  assert.equal(sold.status, 201);
  assert.equal(sold.body.invoice.createdBy.id, staff.id, "the sale is credited to whoever unlocked");

  // A PIN on the shop phone can't rename the account.
  assert.equal((await request("PATCH", "/auth/me", { token: deviceToken, body: { name: "Someone Else" } })).status, 403);
  const ownerOnPhone = (await request("POST", "/device/unlock", { cookie, body: { userId: owner.id, pin: "9361" } })).body.accessToken;
  const shopsOnPhone = await request("GET", "/shops", { token: ownerOnPhone });
  assert.deepEqual(shopsOnPhone.body.shops.map((s) => s.id), [shop.id], "only this phone's shop");
  assert.equal((await request("GET", `/shops/${other.id}`, { token: ownerOnPhone })).status, 404);
  assert.equal((await request("PATCH", `/shops/${shop.id}/members/${member.id}`, { token: ownerOnPhone, body: { status: "SUSPENDED" } })).status, 403);
  assert.equal((await request("PUT", `/shops/${shop.id}/my-pin`, { token: ownerOnPhone, body: { pin: "5038" } })).status, 403);
  assert.equal((await request("GET", "/admin/shops", { token: ownerOnPhone })).status, 403);
  await request("POST", `/shops/${shop.id}/invoices`, { token: ownerOnPhone, body: { items: [{ productId: plug.id, quantity: 1 }], paid: { method: "CASH" } } });

  // Staff board: best seller first.
  const board = await request("GET", `/shops/${shop.id}/staff-board?period=today`, { token: ownerToken });
  assert.deepEqual(board.body.people.map((p) => [p.name, p.salesKobo]), [["Chidi", 400_000], ["Ada", 200_000]]);
  assert.equal((await request("GET", `/shops/${shop.id}/staff-board`, { token: staffToken })).status, 403);

  // Wrong PINs lock that person after 5 tries, even with the right PIN afterwards.
  for (let i = 0; i < 5; i++) await request("POST", "/device/unlock", { cookie, body: { userId: staff.id, pin: "0001" } });
  const locked = await request("POST", "/device/unlock", { cookie, body: { userId: staff.id, pin: "4827" } });
  assert.equal(locked.status, 429);
  assert.match(locked.body.message, /Too many wrong PINs/);

  // Suspended staff can't unlock; removing the phone ends its sessions on the next request.
  await prisma.shopPin.update({ where: { shopId_userId: { shopId: shop.id, userId: staff.id } }, data: { lockedUntil: null, failedAttempts: 0 } });
  await prisma.shopDevice.updateMany({ where: { shopId: shop.id }, data: { failedPins: 0, lockedUntil: null } });
  await request("PATCH", `/shops/${shop.id}/members/${member.id}`, { token: ownerToken, body: { status: "SUSPENDED" } });
  assert.equal((await request("POST", "/device/unlock", { cookie, body: { userId: staff.id, pin: "4827" } })).status, 403);
  const deviceId = made.body.device.id;
  assert.equal((await request("DELETE", `/shops/${shop.id}/devices/${deviceId}`, { token: ownerToken })).status, 204);
  assert.equal((await request("GET", `/shops/${shop.id}/products`, { token: ownerOnPhone })).status, 401);
  assert.equal((await request("GET", "/device", { cookie })).status, 404);
});

test("phase 2: credit sales, part payments, debtors book", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "InvoicePayment" LIMIT 1`;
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
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Chidi", email: "p2-staff@afia.test", emailVerifiedAt: new Date() } });
  const call = (user) => async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(user)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const ownerApi = call(owner);
  const staffApi = call(staff);
  const shop = (await ownerApi("POST", "/shops", { name: "Ada Mart", phone: "08000099911", type: "ONLINE" })).body.shop;
  await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Chidi", email: "p2-staff@afia.test", role: "STAFF" });
  const rice = (await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Rice", priceKobo: 1_000_000, quantity: 10 })).body.product;
  const stock = async () => (await prisma.product.findUnique({ where: { id: rice.id } })).quantity;
  const customer = { name: "Mama Ngozi", phone: "08031234567" };

  // Needs a customer; staff need approval.
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: rice.id, quantity: 1 }], credit: {} })).status, 400);
  const asked = await staffApi("POST", `/shops/${shop.id}/invoices`, { customer, items: [{ productId: rice.id, quantity: 1 }], credit: {} });
  assert.equal(asked.status, 403);
  assert.equal(asked.body.code, "APPROVAL_REQUIRED");

  // Owner sells 3 bags (₦30,000) on credit with ₦5,000 now: stock goes out at once.
  const sold = await ownerApi("POST", `/shops/${shop.id}/invoices`, {
    customer,
    items: [{ productId: rice.id, quantity: 3 }],
    credit: { firstPayment: { amountKobo: 500_000, method: "CASH" } },
  });
  assert.equal(sold.status, 201);
  const inv = sold.body.invoice;
  assert.equal(inv.status, "UNPAID");
  assert.ok(inv.creditAt);
  assert.equal(Number(inv.paidKobo), 500_000);
  assert.equal(await stock(), 7);

  // Staff approval path for a second credit sale.
  const req = await staffApi("POST", `/shops/${shop.id}/approvals`, {
    type: "SALE",
    sale: { customer, items: [{ productId: rice.id, quantity: 1 }], credit: {} },
  });
  assert.equal(req.status, 201);
  assert.match(req.body.request.summary, /Credit sale/);
  await ownerApi("POST", `/shops/${shop.id}/approvals/${req.body.request.id}/approve`, {});
  assert.equal(await stock(), 6);

  // Debtors book: one customer, owes ₦25,000 + ₦10,000.
  const book = (await ownerApi("GET", `/shops/${shop.id}/debtors`)).body;
  assert.equal(book.debtors.length, 1);
  assert.equal(book.debtors[0].owedKobo, 3_500_000);
  assert.equal(book.debtors[0].invoices, 2);
  const custId = book.debtors[0].customer.id;
  const staffBook = (await staffApi("GET", `/shops/${shop.id}/debtors`)).body;
  assert.equal(staffBook.totalOwedKobo, 1_000_000, "staff see only credit they sold");

  // Part payments: can't overpay; the last one issues the receipt and stock doesn't move again.
  assert.equal((await staffApi("POST", `/shops/${shop.id}/invoices/${inv.id}/payments`, { amountKobo: 3_000_000, method: "CASH" })).status, 404, "staff can't reach the owner's sale");
  const over = await ownerApi("POST", `/shops/${shop.id}/invoices/${inv.id}/payments`, { amountKobo: 2_600_000, method: "CASH" });
  assert.equal(over.status, 400);
  assert.match(over.body.message, /25,000/);
  const part = await ownerApi("POST", `/shops/${shop.id}/invoices/${inv.id}/payments`, { amountKobo: 1_000_000, method: "TRANSFER" });
  assert.equal(part.body.invoice.status, "UNPAID");
  const last = await ownerApi("POST", `/shops/${shop.id}/invoices/${inv.id}/payments`, { amountKobo: 1_500_000, method: "CASH" });
  assert.equal(last.body.invoice.status, "PAID");
  assert.ok(last.body.invoice.receiptNumber);
  assert.equal(last.body.invoice.payments.length, 3);
  assert.equal(await stock(), 6, "stock unchanged on payment");
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/invoices/${inv.id}/payments`, { amountKobo: 100, method: "CASH" })).status, 409);

  // Drawer: ₦5,000 + ₦15,000 cash came in today.
  const day = (await ownerApi("GET", `/shops/${shop.id}/day-close`)).body;
  assert.equal(day.expected.cashSalesKobo, 2_000_000);
  assert.equal(day.expected.transferKobo, 1_000_000);

  // Reminder is noted; cancelling the open credit sale returns its stock.
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/debtors/${custId}/reminded`)).status, 204);
  const detail = (await ownerApi("GET", `/shops/${shop.id}/debtors/${custId}`)).body;
  assert.equal(detail.invoices.length, 1);
  assert.ok(detail.invoices[0].remindedAt);
  await ownerApi("POST", `/shops/${shop.id}/invoices/${detail.invoices[0].id}/cancel`);
  assert.equal(await stock(), 7);
  assert.equal((await ownerApi("GET", `/shops/${shop.id}/debtors`)).body.debtors.length, 0);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/debtors/${custId}/reminded`)).status, 400);
});

test("phase 2: expenses and profit", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "Expense" LIMIT 1`;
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
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Chidi", email: "p2-staff@afia.test", emailVerifiedAt: new Date() } });
  const call = (user) => async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(user)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const ownerApi = call(owner);
  const staffApi = call(staff);
  const shop = (await ownerApi("POST", "/shops", { name: "Ada Mart", phone: "08000099911", type: "ONLINE" })).body.shop;
  await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Chidi", email: "p2-staff@afia.test", role: "STAFF" });
  // Bought at ₦6,000, sells at ₦10,000.
  const rice = (await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Rice", priceKobo: 1_000_000, costKobo: 600_000, quantity: 20 })).body.product;
  const plain = (await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Salt", priceKobo: 50_000, quantity: 20 })).body.product;

  await staffApi("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: rice.id, quantity: 3 }], paid: { method: "CASH" } }); // ₦30,000
  await staffApi("POST", `/shops/${shop.id}/invoices`, { items: [{ productId: plain.id, quantity: 2 }], paid: { method: "CASH" } }); // ₦1,000, no cost

  // Staff record a cash expense; they see only theirs and can't backdate far.
  const okada = await staffApi("POST", `/shops/${shop.id}/expenses`, { category: "STOCK_TRANSPORT", amountKobo: 150_000, method: "CASH", note: "Okada to Ogbete" });
  assert.equal(okada.status, 201);
  const old = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  assert.equal((await staffApi("POST", `/shops/${shop.id}/expenses`, { category: "FOOD", amountKobo: 100, method: "CASH", date: old })).status, 400);
  await ownerApi("POST", `/shops/${shop.id}/expenses`, { category: "RENT", amountKobo: 1_000_000, method: "TRANSFER" });
  assert.equal((await staffApi("GET", `/shops/${shop.id}/expenses`)).body.expenses.length, 1);
  const all = (await ownerApi("GET", `/shops/${shop.id}/expenses`)).body;
  assert.equal(all.expenses.length, 2);
  assert.equal(all.totalKobo, 1_150_000);

  // Drawer: ₦31,000 cash in, ₦1,500 cash out on transport.
  const day = (await ownerApi("GET", `/shops/${shop.id}/day-close`)).body;
  assert.equal(day.expected.cashExpensesKobo, 150_000);
  const closed = await ownerApi("POST", `/shops/${shop.id}/day-close`, { openingCashKobo: 0, countedCashKobo: 2_950_000 });
  assert.equal(closed.body.close.differenceKobo, 0);

  // Profit: sales ₦31,000 − cost ₦18,000 = ₦13,000 gross; − ₦11,500 expenses = ₦1,500 net.
  assert.equal((await staffApi("GET", `/shops/${shop.id}/reports/profit`)).status, 403);
  const p = (await ownerApi("GET", `/shops/${shop.id}/reports/profit`)).body;
  assert.equal(p.salesKobo, 3_100_000);
  assert.equal(p.costKobo, 1_800_000);
  assert.equal(p.grossProfitKobo, 1_300_000);
  assert.equal(p.expensesKobo, 1_150_000);
  assert.equal(p.netProfitKobo, 150_000);
  assert.equal(p.linesWithoutCost, 1);
  assert.equal(p.topProducts[0].name, "Rice");
  assert.equal(p.topProducts[0].profitKobo, 1_200_000);

  // Staff can remove their own expense today, not the owner's.
  const rent = all.expenses.find((e) => e.category === "RENT");
  assert.equal((await staffApi("DELETE", `/shops/${shop.id}/expenses/${rent.id}`)).status, 404);
  assert.equal((await staffApi("DELETE", `/shops/${shop.id}/expenses/${okada.body.expense.id}`)).status, 204);
});

test("phase 2: suppliers and purchases", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "Purchase" LIMIT 1`;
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
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Chidi", email: "p2-staff@afia.test", emailVerifiedAt: new Date() } });
  const call = (user) => async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(user)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const ownerApi = call(owner);
  const staffApi = call(staff);
  const shop = (await ownerApi("POST", "/shops", { name: "Ada Mart", phone: "08000099911", type: "ONLINE" })).body.shop;
  await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Chidi", email: "p2-staff@afia.test", role: "STAFF" });
  const rice = (await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Rice", priceKobo: 1_000_000, costKobo: 600_000, quantity: 2 })).body.product;
  const tyre = (
    await ownerApi("POST", `/shops/${shop.id}/products`, {
      name: "Tyre",
      priceKobo: 5_000_000,
      variantOptions: [{ name: "Size", values: ["14"] }],
      variants: [{ name: "14", attributes: { Size: "14" }, quantity: 1 }],
    })
  ).body.product;

  assert.equal((await staffApi("GET", `/shops/${shop.id}/suppliers`)).status, 403);

  // 10 bags at ₦6,500 + 4 tyres at ₦40,000 = ₦225,000; ₦100,000 paid in cash now.
  const bought = await ownerApi("POST", `/shops/${shop.id}/purchases`, {
    supplier: { name: "Emeka Wholesale", phone: "08035550000" },
    items: [
      { productId: rice.id, quantity: 10, unitCostKobo: 650_000 },
      { productId: tyre.id, variantId: tyre.variants[0].id, quantity: 4, unitCostKobo: 4_000_000 },
    ],
    paid: { amountKobo: 10_000_000, method: "CASH" },
  });
  assert.equal(bought.status, 201);
  const pur = bought.body.purchase;
  assert.equal(pur.number, 1);
  assert.equal(pur.ref, `P${shop.code}${pur.ref.slice(5, 13)}001`, "purchase number in the invoice format");
  assert.equal(Number(pur.totalKobo), 22_500_000);
  const riceNow = await prisma.product.findUnique({ where: { id: rice.id } });
  assert.equal(riceNow.quantity, 12);
  assert.equal(Number(riceNow.costKobo), 650_000, "cost price follows the latest purchase");
  const variantNow = await prisma.productVariant.findUnique({ where: { id: tyre.variants[0].id } });
  assert.equal(variantNow.quantity, 5);
  assert.equal((await prisma.stockMovement.count({ where: { purchaseId: pur.id, reason: "PURCHASE" } })), 2);

  // Supplier balance; pay part, can't overpay.
  const list = (await ownerApi("GET", `/shops/${shop.id}/suppliers`)).body;
  assert.equal(list.suppliers[0].owedKobo, 12_500_000);
  assert.equal((await ownerApi("POST", `/shops/${shop.id}/purchases/${pur.id}/payments`, { amountKobo: 13_000_000, method: "TRANSFER" })).status, 400);
  const paid = await ownerApi("POST", `/shops/${shop.id}/purchases/${pur.id}/payments`, { amountKobo: 12_500_000, method: "TRANSFER" });
  assert.equal(Number(paid.body.purchase.paidKobo), 22_500_000);
  assert.equal((await ownerApi("GET", `/shops/${shop.id}/suppliers`)).body.totalOwedKobo, 0);
  assert.equal((await ownerApi("GET", `/shops/${shop.id}/purchases?owing=1`)).body.purchases.length, 0);

  // The ₦100,000 cash came out of the drawer.
  const day = (await ownerApi("GET", `/shops/${shop.id}/day-close`)).body;
  assert.equal(day.expected.cashSuppliersKobo, 10_000_000);
});

test("phase 2: barcodes and exports", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "ShopBarcode" LIMIT 1`;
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
  const staff = await prisma.user.create({ data: { phone: PHONES.staff, name: "Chidi", email: "p2-staff@afia.test", emailVerifiedAt: new Date() } });
  const call = (user) => async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(user)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const json = res.headers.get("content-type")?.includes("json");
    return { status: res.status, body: json && text ? JSON.parse(text) : text, headers: res.headers };
  };
  const ownerApi = call(owner);
  const staffApi = call(staff);
  const shop = (await ownerApi("POST", "/shops", { name: "Ada Mart", phone: "08000099911", type: "ONLINE" })).body.shop;
  await ownerApi("POST", `/shops/${shop.id}/members`, { name: "Chidi", email: "p2-staff@afia.test", role: "STAFF" });

  const milk = (await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Peak Milk", priceKobo: 50_000, costKobo: 40_000, quantity: 10, barcode: "6151100012345" })).body.product;
  assert.equal(milk.barcode, "6151100012345");
  const shirt = (
    await ownerApi("POST", `/shops/${shop.id}/products`, {
      name: "Shirt",
      priceKobo: 800_000,
      variantOptions: [{ name: "Size", values: ["M", "L"] }],
      variants: [
        { name: "M", attributes: { Size: "M" }, quantity: 2, barcode: "SHIRT-M" },
        { name: "L", attributes: { Size: "L" }, quantity: 2, barcode: "SHIRT-L" },
      ],
    })
  ).body.product;

  // Same code on another product: refused, naming who has it.
  const dup = await ownerApi("POST", `/shops/${shop.id}/products`, { name: "Fake Milk", priceKobo: 100, barcode: "6151100012345" });
  assert.equal(dup.status, 409);
  assert.match(dup.body.message, /Peak Milk/);
  assert.equal(await prisma.product.count({ where: { shopId: shop.id, name: "Fake Milk" } }), 0, "nothing half-saved");

  // Scans: staff can look up; a variant code names the option.
  const scan = await staffApi("GET", `/shops/${shop.id}/products/barcode/SHIRT-L`);
  assert.equal(scan.body.product.id, shirt.id);
  assert.equal(scan.body.variantId, shirt.variants.find((v) => v.name === "L").id);
  assert.equal(scan.body.product.costKobo, undefined, "staff still don't see cost");
  assert.equal((await staffApi("GET", `/shops/${shop.id}/products/barcode/NOPE1234`)).status, 404);

  // Changing a barcode frees the old one.
  await ownerApi("PATCH", `/shops/${shop.id}/products/${milk.id}`, { barcode: "6151100099999" });
  assert.equal((await staffApi("GET", `/shops/${shop.id}/products/barcode/6151100012345`)).status, 404);
  assert.equal((await staffApi("GET", `/shops/${shop.id}/products/barcode/6151100099999`)).body.product.id, milk.id);

  // Exports.
  await ownerApi("POST", `/shops/${shop.id}/invoices`, { customer: { name: "=HYPERLINK(\"http://evil\")" }, items: [{ productId: milk.id, quantity: 2 }], paid: { method: "CASH" } });
  const csv = await ownerApi("GET", `/shops/${shop.id}/export/sales.csv`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-disposition"), /sales_.*\.csv/);
  const lines = csv.body.replace(/^﻿/, "").trim().split("\r\n");
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^I[A-HJ-NP-Z2-9]{4}\d{8}001,R[A-HJ-NP-Z2-9]{4}\d{8}001,/m);
  assert.match(lines[1], /"'=HYPERLINK/, "formula is defused");
  assert.match(lines[1], /,1000\.00,1000\.00,cash,/);
  assert.equal((await staffApi("GET", `/shops/${shop.id}/export/sales.csv`)).status, 403);

  const staffProducts = (await staffApi("GET", `/shops/${shop.id}/export/products.csv`)).body;
  assert.ok(!staffProducts.includes("Cost"), "no cost column for staff");
  const ownerProducts = (await ownerApi("GET", `/shops/${shop.id}/export/products.csv`)).body;
  assert.match(ownerProducts, /Shirt,L,SHIRT-L,8000\.00/);
  assert.match(ownerProducts, /Peak Milk,,6151100099999,500\.00,400\.00/);
});

test("phase 2: saving variants keeps fields the form didn't send", async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "ShopBarcode" LIMIT 1`;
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
  const api = async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(owner)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const shop = (await api("POST", "/shops", { name: "Ada Mart", phone: "08000099911", type: "ONLINE" })).body.shop;
  const p = (
    await api("POST", `/shops/${shop.id}/products`, {
      name: "Shirt",
      priceKobo: 800_000,
      barcode: "SHIRT-ANY",
      variantOptions: [{ name: "Size", values: ["M"] }],
      variants: [{ name: "M", attributes: { Size: "M" }, quantity: 2, barcode: "SHIRT-M", minPriceKobo: 700_000 }],
    })
  ).body.product;
  const m = p.variants[0];
  // The product form sends only name, attributes and prices for existing variants.
  const saved = await api("PATCH", `/shops/${shop.id}/products/${p.id}`, {
    name: "Shirt (cotton)",
    variants: [{ id: m.id, name: "M", attributes: { Size: "M" }, priceKobo: 850_000 }],
  });
  assert.equal(saved.status, 200);
  const v = await prisma.productVariant.findUnique({ where: { id: m.id } });
  assert.equal(v.barcode, "SHIRT-M");
  assert.equal(Number(v.minPriceKobo), 700_000);
  assert.equal(Number(v.priceKobo), 850_000);
  assert.equal((await prisma.product.findUnique({ where: { id: p.id } })).barcode, "SHIRT-ANY");
  assert.equal(await prisma.shopBarcode.count({ where: { productId: p.id } }), 2);
  // "" clears a barcode.
  await api("PATCH", `/shops/${shop.id}/products/${p.id}`, { barcode: "" });
  assert.equal((await prisma.product.findUnique({ where: { id: p.id } })).barcode, null);
  assert.equal(await prisma.shopBarcode.count({ where: { productId: p.id } }), 1);
});

test("phase 2: offline sales are saved once, at the time they happened", async (t) => {
  try {
    await prisma.$queryRaw`SELECT "clientRef" FROM "Invoice" LIMIT 1`;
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
  const api = async (method, path, body) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signAccessToken(owner)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const shop = (await api("POST", "/shops", { name: "Ada Mart", phone: "08000099911", type: "ONLINE" })).body.shop;
  const rice = (await api("POST", `/shops/${shop.id}/products`, { name: "Rice", priceKobo: 100_000, quantity: 5 })).body.product;
  const clientRef = crypto.randomUUID();
  const soldAt = new Date(Date.now() - 5 * 3_600_000);
  const sale = { items: [{ productId: rice.id, quantity: 2 }], paid: { method: "CASH" }, force: true, clientRef, soldAt };

  // Sent three times, two of them at once: one sale, one stock movement.
  const [a, b] = await Promise.all([api("POST", `/shops/${shop.id}/invoices`, sale), api("POST", `/shops/${shop.id}/invoices`, sale)]);
  const c = await api("POST", `/shops/${shop.id}/invoices`, sale);
  assert.ok([a.status, b.status, c.status].every((s) => s === 201));
  assert.equal(new Set([a.body.invoice.id, b.body.invoice.id, c.body.invoice.id]).size, 1);
  assert.equal(await prisma.invoice.count({ where: { shopId: shop.id } }), 1);
  assert.equal((await prisma.product.findUnique({ where: { id: rice.id } })).quantity, 3);
  const inv = await prisma.invoice.findUnique({ where: { id: a.body.invoice.id }, include: { payments: true } });
  assert.equal(inv.paidAt.getTime(), soldAt.getTime());
  assert.equal(inv.payments[0].receivedAt.getTime(), soldAt.getTime());

  // Future times become now; very old offline sales are refused.
  const future = await api("POST", `/shops/${shop.id}/invoices`, { ...sale, clientRef: crypto.randomUUID(), soldAt: new Date(Date.now() + 86_400_000) });
  assert.ok(new Date(future.body.invoice.paidAt).getTime() <= Date.now());
  const old = await api("POST", `/shops/${shop.id}/invoices`, { ...sale, clientRef: crypto.randomUUID(), soldAt: new Date(Date.now() - 4 * 86_400_000) });
  assert.equal(old.status, 400);
});
