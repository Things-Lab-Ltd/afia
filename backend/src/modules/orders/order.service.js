const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { watDate, watDateStart, DAY_MS } = require("../../utils/time");
const { limit } = require("../../utils/rateLimit");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { notify, signal, shopRecipients } = require("../notifications/notification.service");
const { computeTotals, loadInvoice, forRole, buildLines, documentInclude } = require("../sales/invoice.service");
const { codeProblem, codeAmount, useCodeInTx, useOfferInTx } = require("../promotions/promo.service");
const { heldQuantities, createHoldsInTx, lockProductsInTx } = require("../payments/holds");
const checkout = require("../payments/checkout.service");

// How long stock waits for an online payment to finish.
const PAY_WINDOW_MS = 30 * 60 * 1000;

const OPEN = ["NEW", "CONFIRMED", "ON_THE_WAY", "READY_FOR_PICKUP"];
// Forward only. The middle step depends on how the order reaches the buyer.
const RANK = { NEW: 0, CONFIRMED: 1, ON_THE_WAY: 2, READY_FOR_PICKUP: 2, COMPLETED: 3 };
const STATUS_TEXT = { CONFIRMED: "confirmed", ON_THE_WAY: "on the way", READY_FOR_PICKUP: "ready for pickup", COMPLETED: "completed" };
const MAX_OPEN_PER_BUYER = 5;
// The order's number as people see it (assigned by the database, see Invoice.invoiceRef).
const orderLabel = (invoice) => invoice.invoiceRef;

// What the buyer sees after ordering (and on a retry of the same order).
const buyerView = (invoice, shop) => ({
  number: orderLabel(invoice),
  totalKobo: invoice.totalKobo,
  discountKobo: invoice.discountKobo,
  deliveryKobo: invoice.deliveryKobo,
  fulfillment: invoice.fulfillment,
  deliveryZone: invoice.deliveryZone,
  holdUntil: invoice.holdUntil,
  payOnline: invoice.payOnline,
  layawayDueAt: invoice.layawayDueAt,
  publicToken: invoice.publicToken,
  items: invoice.items.map((i) => ({ description: i.description, quantity: i.quantity, lineTotalKobo: i.lineTotalKobo })),
  shop: { name: shop.name, whatsapp: shop.whatsapp, phone: shop.phone },
});

const findShop = async (slug) => {
  const shop = await prisma.shop.findUnique({
    where: { slug: String(slug) },
    select: {
      id: true, name: true, type: true, status: true, acceptsOrders: true, whatsapp: true, phone: true,
      cardPayments: true, layaway: true, layawayDays: true, layawayMinBps: true, kycStatus: true, payout: { select: { subaccountCode: true, provider: true } },
    },
  });
  if (!shop || shop.status === "SUSPENDED") throw new AppError(404, "Shop not found");
  return shop;
};

// Only what's on sale, with a price, and in stock (less what other orders hold). Stock is taken when paid.
const checkItems = async (shopId, items, offerProductId = null, db = prisma) => {
  const ids = [...new Set(items.map((i) => i.productId))];
  const held = await heldQuantities(db, ids);
  const products = await db.product.findMany({
    where: { id: { in: ids }, shopId },
    select: { id: true, name: true, isActive: true, priceMode: true, quantity: true, variants: { select: { id: true, name: true, isActive: true, quantity: true } } },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  const wanted = new Map();
  for (const item of items) {
    const p = byId.get(item.productId);
    if (!p || !p.isActive) throw new AppError(400, "Something in your cart is no longer sold here. Remove it and try again.");
    if (p.priceMode === "CALL_FOR_PRICE" && p.id !== offerProductId) throw new AppError(400, `Call the shop for the price of ${p.name}`);
    const variant = item.variantId ? p.variants.find((v) => v.id === item.variantId && v.isActive) : null;
    if (item.variantId && !variant) throw new AppError(400, `That option of ${p.name} is no longer available`);
    const key = variant ? `v:${variant.id}` : `p:${p.id}`;
    const entry = wanted.get(key) ?? { name: variant ? `${p.name} (${variant.name})` : p.name, have: (variant ? variant.quantity : p.quantity) - (held.get(key) ?? 0), want: 0 };
    entry.want += item.quantity;
    wanted.set(key, entry);
  }
  for (const w of wanted.values()) {
    if (w.have <= 0) throw new AppError(409, `${w.name} is out of stock`);
    if (w.want > w.have) throw new AppError(409, `Only ${w.have} ${w.name} left`);
  }
};

const placeOrder = async (slug, body, ip) => {
  await limit(`order:ip:${ip}`, 20, 3_600_000, "Too many orders from this network. Try again in an hour.");
  const shop = await findShop(slug);
  const existing = await prisma.invoice.findUnique({ where: { shopId_clientRef: { shopId: shop.id, clientRef: body.clientRef } }, include: { items: true } });
  if (existing) return { order: buyerView(existing, shop), payment: existing.payOnline ? await checkout.resumePayment(existing) : null };
  if (!shop.acceptsOrders) throw new AppError(400, "This shop isn't taking orders online right now. Call or WhatsApp them.");
  if (body.fulfillment === "PICKUP" && shop.type !== "PHYSICAL") throw new AppError(400, "This is an online store. Choose delivery.");
  const online = body.payment === "ONLINE" || body.payment === "LAYAWAY";
  if (online && !checkout.canTakeOnline(shop)) throw new AppError(400, "This shop doesn't take online payments. Choose pay on delivery.");
  if (body.payment === "LAYAWAY" && !shop.layaway) throw new AppError(400, "This shop doesn't do pay small small");

  const phone = body.buyer.phone;
  await limit(`order:phone:${shop.id}:${phone}`, 10, DAY_MS, "You've sent a lot of orders today. Call the shop instead.");
  const open = await prisma.invoice.count({ where: { shopId: shop.id, source: "STOREFRONT", customerPhone: phone, status: "UNPAID", orderStatus: { in: OPEN } } });
  if (open >= MAX_OPEN_PER_BUYER) throw new AppError(429, "You have several orders waiting at this shop. Contact them first.");

  let zone = null;
  if (body.fulfillment === "DELIVERY") {
    const zones = await prisma.deliveryZone.findMany({ where: { shopId: shop.id }, select: { id: true, name: true, feeKobo: true } });
    // No areas set: the fee is agreed with the seller. Otherwise one of theirs must be picked.
    if (zones.length) {
      zone = zones.find((z) => z.id === body.zoneId);
      if (!zone) throw new AppError(400, "Choose where to deliver to. The list may have changed; refresh the page.");
    }
  }

  // Bundles become their items; the saving is a discount on the order.
  const bundleIds = [...new Set(body.items.filter((i) => i.bundleId).map((i) => i.bundleId))];
  const bundles = bundleIds.length
    ? await prisma.bundle.findMany({ where: { id: { in: bundleIds }, shopId: shop.id, isActive: true }, include: { items: true } })
    : [];
  if (bundles.length !== bundleIds.length) throw new AppError(400, "A bundle in your cart is no longer available. Remove it and try again.");
  const items = [];
  const bundleParts = [];
  let offerItem = null;
  for (const line of body.items) {
    if (line.bundleId) {
      const bundle = bundles.find((b) => b.id === line.bundleId);
      const start = items.length;
      for (const bi of bundle.items) items.push({ productId: bi.productId, variantId: bi.variantId ?? undefined, quantity: bi.quantity * line.quantity });
      bundleParts.push({ bundle, quantity: line.quantity, start, end: items.length });
    } else {
      const item = { productId: line.productId, variantId: line.variantId, quantity: line.quantity };
      if (line.offerToken) {
        // Checked again (and used up) inside the transaction; here it sets the price.
        const offer = await prisma.offer.findUnique({ where: { token: line.offerToken } });
        if (!offer || offer.shopId !== shop.id || offer.status !== "ACCEPTED" || !offer.expiresAt || offer.expiresAt <= new Date()) {
          throw new AppError(400, "That offer can't be used. It may have expired or been used already.");
        }
        item.unitPriceKobo = Number(offer.amountKobo);
        offerItem = { token: line.offerToken, item };
      }
      items.push(item);
    }
  }
  if (items.length > 60) throw new AppError(400, "That's too many items for one order");

  await checkItems(shop.id, items, offerItem?.item.productId ?? null);
  const lines = await buildLines(shop.id, items);
  const itemsKobo = lines.reduce((s, l) => s + l.lineTotalKobo, 0);
  const bundleSaving = bundleParts.reduce((s, p) => {
    const separate = lines.slice(p.start, p.end).reduce((t, l) => t + l.lineTotalKobo, 0);
    return s + Math.max(0, separate - Number(p.bundle.priceKobo) * p.quantity);
  }, 0);
  let code = null;
  let codeOff = 0;
  if (body.discountCode) {
    code = await prisma.discountCode.findUnique({ where: { shopId_code: { shopId: shop.id, code: body.discountCode } } });
    const problem = codeProblem(code, itemsKobo - bundleSaving);
    if (problem) throw new AppError(400, problem);
    codeOff = codeAmount(code, itemsKobo - bundleSaving);
  }
  const totals = computeTotals(lines, bundleSaving + codeOff, zone ? Number(zone.feeKobo) : 0);
  const dailyPostId = await require("../posts/post.service").postIdForOrder(shop.id, body.postCode);
  // Pay small small: at least the shop's first share now, the rest by the due date.
  let firstPayKobo = totals.totalKobo;
  if (body.payment === "LAYAWAY") {
    const min = Math.ceil((totals.totalKobo * shop.layawayMinBps) / 10_000);
    firstPayKobo = Math.min(totals.totalKobo, Math.max(min, body.depositKobo ?? min));
    if (firstPayKobo >= totals.totalKobo) throw new AppError(400, "That's the whole amount. Choose pay now instead.");
  }
  // Kept aside until the end of tomorrow (WAT).
  const holdUntil = body.reserve ? watDateStart(watDate(new Date(Date.now() + 2 * DAY_MS))) : null;

  let placed;
  try {
    placed = await prisma.$transaction(async (tx) => {
      // Links to the shop's customer list, but a buyer can never rename an existing customer.
      // Holding stock: check again with the products locked, so two buyers can't both get the last one.
      const holding = online || body.reserve;
      if (holding) {
        await lockProductsInTx(tx, items.map((i) => i.productId));
        await checkItems(shop.id, items, offerItem?.item.productId ?? null, tx);
      }
      const customer = await tx.customer.upsert({
        where: { shopId_phone: { shopId: shop.id, phone } },
        update: {},
        create: { shopId: shop.id, name: body.buyer.name, phone },
      });
      const { invoiceCounter } = await tx.shop.update({ where: { id: shop.id }, data: { invoiceCounter: { increment: 1 } }, select: { invoiceCounter: true } });
      if (code) await useCodeInTx(tx, code.id);
      const offer = offerItem ? await useOfferInTx(tx, shop.id, offerItem.token, offerItem.item) : null;
      const now = new Date();
      const invoice = await tx.invoice.create({
        data: {
          shopId: shop.id,
          customerId: customer.id,
          customerName: body.buyer.name,
          customerPhone: phone,
          customerEmail: body.buyer.email ? body.buyer.email.toLowerCase() : null,
          number: invoiceCounter,
          ...totals,
          publicToken: crypto.randomBytes(16).toString("hex"),
          clientRef: body.clientRef,
          source: "STOREFRONT",
          orderStatus: "NEW",
          orderStatusAt: now,
          fulfillment: body.fulfillment,
          deliveryZone: zone?.name ?? null,
          deliveryAddress: body.fulfillment === "DELIVERY" ? body.address : null,
          buyerNote: body.note || null,
          holdUntil,
          payOnline: online,
          dailyPostId,
          layawayDueAt: body.payment === "LAYAWAY" ? new Date(now.getTime() + shop.layawayDays * DAY_MS) : null,
          discountCode: code?.code ?? null,
          offerId: offer?.id ?? null,
          note: bundleParts.length ? `Bundle: ${bundleParts.map((p) => `${p.quantity} × ${p.bundle.name}`).join(", ")}`.slice(0, 300) : null,
          items: { create: lines.map(({ listUnitKobo, minUnitKobo, ...row }) => row) },
        },
        include: { items: true },
      });
      if (holding) await createHoldsInTx(tx, invoice.id, items, online ? new Date(now.getTime() + PAY_WINDOW_MS) : holdUntil);
      // Paying online: the seller hears about it when the money arrives (see payments/checkout).
      if (online) return { invoice, order: buyerView(invoice, shop) };
      const how = body.fulfillment === "DELIVERY" ? `delivery${zone ? ` to ${zone.name}` : ""}` : body.reserve ? "reserve for pickup" : "pickup";
      await logActivity(tx, {
        shopId: shop.id,
        action: "order.placed",
        entityType: "invoice",
        entityId: invoice.id,
        summary: `New order ${orderLabel(invoice)} from ${body.buyer.name} — ${naira(totals.totalKobo)}, ${how}`,
      });
      const handlers = await shopRecipients(tx, shop.id, "order.manage");
      await signal(tx, handlers, "sales", { shopId: shop.id, invoiceId: invoice.id });
      await notify(tx, {
        userIds: handlers,
        shopId: shop.id,
        type: "order.placed",
        title: `New order from ${body.buyer.name}`,
        body: `${lines.length} item${lines.length === 1 ? "" : "s"} · ${naira(totals.totalKobo)} · ${how}`,
        url: `/dashboard/sales/${invoice.id}`,
        data: { invoiceId: invoice.id },
      });
      return { invoice, order: buyerView(invoice, shop) };
    });
  } catch (err) {
    // The same checkout sent twice at once: the other copy won.
    if (err.code === "P2002") {
      const winner = await prisma.invoice.findUnique({ where: { shopId_clientRef: { shopId: shop.id, clientRef: body.clientRef } }, include: { items: true } });
      if (winner) return { order: buyerView(winner, shop), payment: winner.payOnline ? await checkout.resumePayment(winner) : null };
    }
    throw err;
  }
  require("../telemetry/telemetry.service").track("order.placed", {
    shopId: shop.id,
    props: { payment: body.payment, fulfillment: body.fulfillment, items: body.items.length, totalKobo: Number(placed.invoice.totalKobo), discount: Boolean(body.discountCode) },
  });
  if (!placed.invoice.payOnline) {
    await require("./order.email").emailBuyer(placed.invoice.id, "placed");
    return { order: placed.order, payment: null };
  }
  return { order: placed.order, payment: await checkout.startOrderPayment(placed.invoice, firstPayKobo, shop) };
};

const setOrderStatus = async (shopId, invoiceId, user, { status }) => {
  const { invoice, role } = await loadInvoice(shopId, invoiceId, user.id, "order.manage");
  if (invoice.source !== "STOREFRONT") throw new AppError(400, "This sale isn't a storefront order");
  if (invoice.status === "CANCELLED") throw new AppError(400, "This order was cancelled");
  if (status === "ON_THE_WAY" && invoice.fulfillment !== "DELIVERY") throw new AppError(400, "This order is for pickup");
  if (status === "READY_FOR_PICKUP" && invoice.fulfillment !== "PICKUP") throw new AppError(400, "This order is for delivery");
  if (RANK[status] <= RANK[invoice.orderStatus]) throw new AppError(409, `This order is already ${STATUS_TEXT[invoice.orderStatus] ?? "new"}`);
  const result = await prisma.$transaction(async (tx) => {
    // Only from the status we read, so two people tapping at once can't skip or repeat a step.
    const moved = await tx.invoice.updateMany({ where: { id: invoice.id, orderStatus: invoice.orderStatus, status: { not: "CANCELLED" } }, data: { orderStatus: status, orderStatusAt: new Date() } });
    if (!moved.count) throw new AppError(409, "Someone just updated this order. Refresh and try again.");
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "order.status",
      entityType: "invoice",
      entityId: invoice.id,
      summary: `${orderLabel(invoice)} marked ${STATUS_TEXT[status]}`,
    });
    await signal(tx, await shopRecipients(tx, shopId, "order.manage"), "sales", { shopId, invoiceId: invoice.id });
    const updated = await tx.invoice.findUnique({ where: { id: invoice.id }, include: documentInclude });
    return forRole(updated, role);
  });
  await require("./order.email").emailBuyer(invoice.id, status);
  return result;
};

const getOrdering = async (shopId, userId) => {
  const { shop } = await getShopAccess(shopId, userId, "shop.view");
  const zones = await prisma.deliveryZone.findMany({ where: { shopId }, orderBy: { position: "asc" }, select: { id: true, name: true, feeKobo: true } });
  return { acceptsOrders: shop.acceptsOrders, pickup: shop.type === "PHYSICAL", zones };
};

// Saves the settings and the delivery areas. Areas keep their ids when only the fee or order changes.
const setOrdering = async (shopId, user, { acceptsOrders, zones }) => {
  await getShopAccess(shopId, user.id, "shop.edit");
  await prisma.$transaction(async (tx) => {
    await tx.shop.update({ where: { id: shopId }, data: { acceptsOrders } });
    const current = await tx.deliveryZone.findMany({ where: { shopId }, select: { id: true, name: true } });
    const keep = new Map(current.map((z) => [z.name.toLowerCase(), z.id]));
    const wanted = new Set(zones.map((z) => z.name.toLowerCase()));
    await tx.deliveryZone.deleteMany({ where: { shopId, id: { in: current.filter((z) => !wanted.has(z.name.toLowerCase())).map((z) => z.id) } } });
    for (const [position, z] of zones.entries()) {
      const id = keep.get(z.name.toLowerCase());
      if (id) await tx.deliveryZone.update({ where: { id }, data: { name: z.name, feeKobo: z.feeKobo, position } });
      else await tx.deliveryZone.create({ data: { shopId, name: z.name, feeKobo: z.feeKobo, position } });
    }
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "shop.ordering",
      entityType: "shop",
      entityId: shopId,
      summary: `Online orders ${acceptsOrders ? "on" : "off"} · ${zones.length} delivery area${zones.length === 1 ? "" : "s"}`,
    });
  });
  return getOrdering(shopId, user.id);
};

module.exports = { placeOrder, setOrderStatus, getOrdering, setOrdering, orderLabel };
