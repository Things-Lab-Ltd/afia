const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { activeFlash, percentOff } = require("../promotions/flash");
const { unitPriceFor } = require("../../utils/pricing");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { logActivity } = require("../activity/activity.service");
const { saleLimitBreaches, creditBreach } = require("./limits");
const alerts = require("../notifications/sale.alerts");
const loyalty = require("../loyalty/loyalty.service");

const personSelect = { select: { id: true, name: true, phone: true } };

const documentInclude = {
  items: { orderBy: { position: "asc" } },
  customer: { select: { id: true, name: true, phone: true, email: true } },
  createdBy: personSelect,
  paidBy: personSelect,
  cancelledBy: personSelect,
  approvedBy: personSelect,
  transferConfirmedBy: personSelect,
  payments: { orderBy: { receivedAt: "asc" }, include: { receivedBy: personSelect } },
};

// Keeps every amount an exact JavaScript number (about ₦90 trillion), far above any real invoice.
const MAX_TOTAL_KOBO = Number.MAX_SAFE_INTEGER;

// Adds up the lines and the extras. Totals can't go below zero.
const computeTotals = (lines, discountKobo = 0, deliveryKobo = 0) => {
  const subtotalKobo = lines.reduce((sum, l) => sum + l.unitPriceKobo * l.quantity, 0);
  if (subtotalKobo + deliveryKobo > MAX_TOTAL_KOBO) throw new AppError(400, "This invoice total is too large");
  if (discountKobo > subtotalKobo + deliveryKobo) throw new AppError(400, "Discount is more than the total");
  return { subtotalKobo, discountKobo, deliveryKobo, totalKobo: subtotalKobo - discountKobo + deliveryKobo };
};

// Products sold on this invoice, summed per product (the same product can appear on two lines).
const quantitiesByProduct = (items) => {
  const totals = new Map();
  for (const item of items) {
    if (item.productId) totals.set(item.productId, (totals.get(item.productId) ?? 0) + item.quantity);
  }
  return totals;
};

// Stock is held per variant when there is one, otherwise per product.
const stockKey = (item) => (item.variantId ? `v:${item.variantId}` : `p:${item.productId}`);

const quantitiesByStockItem = (items) => {
  const totals = new Map();
  for (const item of items) {
    if (!item.productId) continue;
    const key = stockKey(item);
    const current = totals.get(key) ?? { productId: item.productId, variantId: item.variantId ?? null, quantity: 0 };
    current.quantity += item.quantity;
    totals.set(key, current);
  }
  return [...totals.values()];
};

// Returns the lines that sell more than is in stock, so the seller can confirm.
const findShortages = async (tx, items) => {
  const wanted = quantitiesByStockItem(items);
  if (!wanted.length) return [];
  const productIds = [...new Set(wanted.filter((w) => !w.variantId).map((w) => w.productId))];
  const variantIds = wanted.filter((w) => w.variantId).map((w) => w.variantId);
  // One query at a time: a transaction runs on a single connection.
  const products = productIds.length
    ? await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true, quantity: true } })
    : [];
  const variants = variantIds.length
    ? await tx.productVariant.findMany({
        where: { id: { in: variantIds } },
        select: { id: true, name: true, quantity: true, product: { select: { name: true } } },
      })
    : [];
  const stock = new Map([
    ...products.map((p) => [`p:${p.id}`, { name: p.name, quantity: p.quantity }]),
    ...variants.map((v) => [`v:${v.id}`, { name: `${v.product.name} — ${v.name}`, quantity: v.quantity }]),
  ]);
  return wanted
    .map((w) => ({ w, s: stock.get(stockKey(w)) }))
    .filter(({ w, s }) => s && w.quantity > s.quantity)
    .map(({ w, s }) => ({ productId: w.productId, variantId: w.variantId, name: s.name, inStock: s.quantity, requested: w.quantity }));
};

// Locks the stock row until the transaction ends, so concurrent sales see each other's changes.
const lockProduct = async (tx, productId) => {
  const [row] = await tx.$queryRaw`SELECT "shopId", quantity FROM "Product" WHERE id = ${productId} FOR UPDATE`;
  return row ?? null;
};

const lockVariant = async (tx, variantId) => {
  const [row] = await tx.$queryRaw`
    SELECT v.quantity, v."productId", p."shopId"
    FROM "ProductVariant" v JOIN "Product" p ON p.id = v."productId"
    WHERE v.id = ${variantId} FOR UPDATE OF v`;
  return row ?? null;
};

// Changes one stock item by `change` and records it. Variants also move their product's total.
const moveStock = async (tx, { productId, variantId, change, reason, invoiceId = null, purchaseId = null, note = null, userId = null }) => {
  if (variantId) {
    await tx.productVariant.update({ where: { id: variantId }, data: { quantity: { increment: change } } });
    await tx.product.update({ where: { id: productId }, data: { quantity: { increment: change } } });
  } else {
    await tx.product.update({ where: { id: productId }, data: { quantity: { increment: change } } });
  }
  await tx.stockMovement.create({ data: { productId, variantId, change, reason, invoiceId, purchaseId, note, createdById: userId } });
};

// Stock goes down when money comes in. Never below zero, even when the seller overrides a shortage.
const takeStock = async (tx, invoice, userId) => {
  for (const item of quantitiesByStockItem(invoice.items)) {
    const row = item.variantId ? await lockVariant(tx, item.variantId) : await lockProduct(tx, item.productId);
    if (!row) continue;
    const change = -Math.min(item.quantity, row.quantity);
    if (change === 0) continue;
    await moveStock(tx, { ...item, change, reason: "SALE", invoiceId: invoice.id, userId });
  }
};

// Puts back exactly what this invoice took out.
const returnStock = async (tx, invoice, userId) => {
  const movements = await tx.stockMovement.groupBy({
    by: ["productId", "variantId"],
    where: { invoiceId: invoice.id },
    _sum: { change: true },
  });
  for (const m of movements) {
    const taken = -(m._sum.change ?? 0);
    if (taken <= 0) continue;
    const exists = await tx.product.findUnique({ where: { id: m.productId }, select: { id: true } });
    if (!exists) continue;
    const variantExists = m.variantId
      ? await tx.productVariant.findUnique({ where: { id: m.variantId }, select: { id: true } })
      : null;
    await moveStock(tx, {
      productId: m.productId,
      variantId: variantExists ? m.variantId : null,
      change: taken,
      reason: "SALE_CANCELLED",
      invoiceId: invoice.id,
      userId,
    });
  }
};

const assertNoShortage = async (tx, items, force) => {
  if (force) return [];
  const shortages = await findShortages(tx, items);
  if (shortages.length) {
    throw new AppError(
      409,
      "Some items are more than you have in stock",
      shortages.map((s) => `${s.name}: ${s.inStock} in stock, selling ${s.requested}`)
    );
  }
  return [];
};

// The number people see (assigned by the database trigger Invoice_refs).
const docLabel = (invoice) => invoice.invoiceRef;

// Issues the receipt once the full amount is in. The last payment's method names the receipt's.
// toShopAccount counts only for a transfer, and only if the shop really has a working Afia account.
const finishPaidInTx = async (tx, invoice, method, user, at = new Date(), toShopAccount = false) => {
  const shop = await tx.shop.update({
    where: { id: invoice.shopId },
    data: { receiptCounter: { increment: 1 } },
    select: { receiptCounter: true, dedicatedAccount: { select: { active: true, accountNumber: true } } },
  });
  const intoShopAccount = method === "TRANSFER" && toShopAccount && Boolean(shop.dedicatedAccount?.active && shop.dedicatedAccount.accountNumber);
  return tx.invoice.update({
    where: { id: invoice.id },
    data: {
      status: "PAID",
      paidAt: at,
      paymentMethod: method,
      toShopAccount: intoShopAccount,
      receiptNumber: shop.receiptCounter,
      paidById: user.id,
    },
    include: documentInclude,
  });
};

// Locks the invoice row and reads the money and stock state as it is now.
const lockInvoice = async (tx, invoiceId) => {
  const [row] = await tx.$queryRaw`
    SELECT status::text AS status, "paidKobo", "totalKobo", "creditAt" FROM "Invoice" WHERE id = ${invoiceId} FOR UPDATE`;
  return row ? { ...row, paidKobo: BigInt(row.paidKobo), totalKobo: BigInt(row.totalKobo) } : null;
};

// Records money received. Completes the sale (receipt) when nothing is left to pay.
const addPaymentInTx = async (tx, invoice, { amountKobo, method, note }, user) => {
  const amount = BigInt(amountKobo);
  await tx.invoicePayment.create({
    data: { shopId: invoice.shopId, invoiceId: invoice.id, amountKobo: amount, method, note: note || null, receivedById: user.id },
  });
  const updated = await tx.invoice.update({ where: { id: invoice.id }, data: { paidKobo: { increment: amount } }, select: { paidKobo: true, totalKobo: true } });
  if (updated.paidKobo >= updated.totalKobo) return { invoice: await finishPaidInTx(tx, invoice, method, user), completed: true };
  return { invoice: await tx.invoice.findUnique({ where: { id: invoice.id }, include: documentInclude }), completed: false };
};

// Paid in full now: takes the stock (unless it already went out on credit) and records the payment.
const markPaidInTx = async (tx, invoice, method, user, at = new Date(), toShopAccount = false) => {
  const row = await lockInvoice(tx, invoice.id);
  if (!row.creditAt) await takeStock(tx, invoice, user.id);
  const left = row.totalKobo - row.paidKobo;
  if (left > 0n) {
    await tx.invoicePayment.create({ data: { shopId: invoice.shopId, invoiceId: invoice.id, amountKobo: left, method, receivedById: user.id, receivedAt: at } });
    await tx.invoice.update({ where: { id: invoice.id }, data: { paidKobo: row.totalKobo } });
  }
  return finishPaidInTx(tx, invoice, method, user, at, toShopAccount);
};

// An offline sale keeps the time it happened (so cash lands in the right day), within limits.
const OFFLINE_WINDOW_MS = 72 * 3_600_000;
const saleTime = (data) => {
  const now = new Date();
  if (!data.clientRef || !data.soldAt) return now;
  const t = data.soldAt.getTime();
  if (Number.isNaN(t) || t > now.getTime()) return now;
  if (now.getTime() - t > OFFLINE_WINDOW_MS) throw new AppError(400, "This sale is more than 3 days old. Record it again by hand.");
  return data.soldAt;
};

const findByClientRef = (shopId, clientRef) =>
  clientRef ? prisma.invoice.findUnique({ where: { shopId_clientRef: { shopId, clientRef } }, include: documentInclude }) : null;

// Turns the request's lines into priced lines, reading names, prices and costs from this shop's stock.
const buildLines = async (shopId, items) => {
  const ids = [...new Set(items.filter((i) => i.productId).map((i) => i.productId))];
  const products = ids.length
    ? await prisma.product.findMany({
        where: { id: { in: ids }, shopId },
        select: {
          id: true,
          name: true,
          priceKobo: true,
          priceTiers: true,
          costKobo: true,
          minPriceKobo: true,
          variants: { select: { id: true, name: true, priceKobo: true, costKobo: true, minPriceKobo: true, isActive: true } },
        },
      })
    : [];
  const byId = new Map(products.map((p) => [p.id, p]));
  const totalQty = quantitiesByProduct(items);
  // A flash sale lowers the shop's own price everywhere it sells (app and storefront).
  const flash = await activeFlash(shopId, ids);

  return items.map((item, position) => {
    const product = item.productId ? byId.get(item.productId) : null;
    if (item.productId && !product) throw new AppError(400, "One of the products isn't in this shop");

    let variant = null;
    if (product) {
      const active = product.variants.filter((v) => v.isActive);
      if (item.variantId) {
        variant = active.find((v) => v.id === item.variantId);
        if (!variant) throw new AppError(400, `That option of ${product.name} isn't available`);
      } else if (active.length) {
        throw new AppError(400, `Choose which ${product.name} (size, colour…) you're selling`);
      }
    }

    // The price the shop set for this line (after bulk prices). Prices come back as BigInt.
    const shopUnitKobo = product
      ? unitPriceFor({
          productPriceKobo: product.priceKobo,
          variantPriceKobo: variant?.priceKobo ?? null,
          tiers: product.priceTiers,
          totalQty: totalQty.get(product.id),
        })
      : null;
    const flashBps = product ? (flash.get(product.id)?.bps ?? 0) : 0;
    const listUnitKobo = shopUnitKobo == null ? null : percentOff(shopUnitKobo, flashBps);
    const unitPriceKobo = item.unitPriceKobo ?? listUnitKobo;
    if (unitPriceKobo == null) throw new AppError(400, `Enter a price for ${product.name} (it's set to "Call for price")`);

    const cost = variant?.costKobo ?? product?.costKobo ?? null;
    const setMin = variant?.minPriceKobo ?? product?.minPriceKobo ?? null;
    // During a flash sale the sale price is never "below the lowest price" for staff.
    const min = setMin != null && flashBps && listUnitKobo != null ? Math.min(Number(setMin), listUnitKobo) : setMin;
    return {
      // Used for staff limits only; not stored.
      listUnitKobo,
      minUnitKobo: min == null ? null : Number(min),
      productId: product?.id ?? null,
      variantId: variant?.id ?? null,
      description: item.description ?? (variant ? `${product.name} — ${variant.name}` : product.name),
      unitPriceKobo,
      unitCostKobo: cost == null ? null : Number(cost),
      quantity: item.quantity,
      lineTotalKobo: unitPriceKobo * item.quantity,
      position,
    };
  });
};

// Finds or creates the customer. A phone number identifies a customer within a shop; with no
// phone, an email does. An email given on the sale is saved on the customer for next time.
const resolveCustomer = async (tx, shopId, customer) => {
  if (!customer) return null;
  const { email } = customer;
  if (customer.id) {
    const found = await tx.customer.findFirst({ where: { id: customer.id, shopId } });
    if (!found) throw new AppError(400, "Customer not found");
    return email && email !== found.email ? tx.customer.update({ where: { id: found.id }, data: { email } }) : found;
  }
  if (!customer.name && !customer.phone && !email) return null;
  if (customer.phone) {
    return tx.customer.upsert({
      where: { shopId_phone: { shopId, phone: customer.phone } },
      update: { ...(customer.name && { name: customer.name }), ...(email && { email }) },
      create: { shopId, name: customer.name || customer.phone, phone: customer.phone, email: email ?? null },
    });
  }
  if (email) {
    const known = await tx.customer.findFirst({ where: { shopId, email, phone: null }, orderBy: { updatedAt: "desc" } });
    if (known) return customer.name && customer.name !== known.name ? tx.customer.update({ where: { id: known.id }, data: { name: customer.name } }) : known;
  }
  return tx.customer.create({ data: { shopId, name: customer.name || email, email: email ?? null } });
};

// Removes cost prices from a document for roles that may not see them.
const forRole = (invoice, role) => {
  if (can(role, "product.cost")) return invoice;
  return { ...invoice, items: invoice.items.map(({ unitCostKobo, ...i }) => i) };
};

const assertShopTrading = (shop) => {
  if (shop.status === "SUSPENDED") throw new AppError(403, "This shop is suspended");
};

// Prices the lines and totals, and lists anything over the staff limits.
const prepareSale = async (shop, data) => {
  const lines = await buildLines(shop.id, data.items);
  // A loyalty reward is the shop's own rule, so it doesn't count against staff discount limits.
  const reward = data.loyalty ? await loyalty.quoteReward(shop, data.customer?.id, lines.reduce((n, l) => n + l.unitPriceKobo * l.quantity, 0)) : 0;
  const totals = computeTotals(lines, data.discountKobo + reward, data.deliveryKobo);
  const breaches = saleLimitBreaches(lines, data.discountKobo, shop.staffMaxDiscountBps);
  if (data.credit) breaches.push(creditBreach);
  if (data.credit?.firstPayment && data.credit.firstPayment.amountKobo > totals.totalKobo) {
    throw new AppError(400, "The first payment is more than the sale total");
  }
  return { lines, totals, breaches };
};

const createInvoice = async (shopId, user, data) => {
  const { shop, role } = await getShopAccess(shopId, user.id, "sale.create");
  // Already saved (the app retried after a dropped connection): hand back the same sale.
  const existing = await findByClientRef(shopId, data.clientRef);
  if (existing) return forRole(existing, role);
  assertShopTrading(shop);
  const { lines, totals, breaches } = await prepareSale(shop, data);
  if (breaches.length && !can(role, "sale.discount")) {
    throw new AppError(
      403,
      "This sale needs approval from the owner or a manager",
      breaches.map((b) => b.message),
      "APPROVAL_REQUIRED"
    );
  }
  try {
    const invoice = await prisma.$transaction((tx) => recordSale(tx, { shopId, lines, totals, data, seller: user }));
    return forRole(invoice, role);
  } catch (err) {
    // Two copies of the same offline sale arrived at once; the other one won.
    if (err.code === "P2002" && data.clientRef) {
      const winner = await findByClientRef(shopId, data.clientRef);
      if (winner) return forRole(winner, role);
    }
    throw err;
  }
};

// Writes the invoice (and the receipt, if paid). seller is who made the sale; approver is set when
// an owner or manager approved it over the staff limits. Runs inside the caller's transaction.
const recordSale = async (tx, { shopId, lines, totals, data, seller: user, approver = null }) => {
  // Approved sales are recorded when approved; the request already shows when it was asked.
  const at = approver ? new Date() : saleTime(data);
  let forcedShortages = [];
  // Goods leave the shop when paid now or taken on credit, so both check stock.
  if (data.paid || data.credit) {
    await assertNoShortage(tx, lines, data.force);
    if (data.force) forcedShortages = await findShortages(tx, lines);
  }
  const customer = await resolveCustomer(tx, shopId, data.customer);
  const counter = await tx.shop.update({
    where: { id: shopId },
    data: { invoiceCounter: { increment: 1 } },
    select: { invoiceCounter: true },
  });
  const created = await tx.invoice.create({
    data: {
      shopId,
      customerId: customer?.id ?? null,
      customerName: customer?.name ?? null,
      customerPhone: customer?.phone ?? null,
      customerEmail: customer?.email ?? null,
      number: counter.invoiceCounter,
      ...totals,
      note: data.note || null,
      dueAt: data.dueAt ?? null,
      publicToken: crypto.randomBytes(16).toString("hex"),
      createdById: user.id,
      approvedById: approver?.id ?? null,
      creditAt: data.credit ? at : null,
      clientRef: data.clientRef ?? null,
      issuedAt: at,
      items: { create: lines.map(({ listUnitKobo, minUnitKobo, ...row }) => row) },
    },
    include: documentInclude,
  });
  if (data.loyalty) {
    const shop = await tx.shop.findUnique({ where: { id: shopId } });
    await loyalty.useRewardInTx(tx, shop, customer?.id, created.id, totals.discountKobo - (data.discountKobo ?? 0), user.id);
  }
  let result = created;
  if (data.paid) result = await markPaidInTx(tx, created, data.paid.method, user, at, data.paid.toShopAccount);
  else if (data.credit) {
    await takeStock(tx, created, user.id);
    const first = data.credit.firstPayment;
    result = first ? (await addPaymentInTx(tx, created, first, user)).invoice : await tx.invoice.findUnique({ where: { id: created.id }, include: documentInclude });
  }
  const itemCount = lines.reduce((n, l) => n + l.quantity, 0);
  const first = data.credit?.firstPayment;
  const how = data.paid
    ? ` (${data.paid.method.toLowerCase()})`
    : data.credit
      ? ` on credit${first ? `, ${naira(first.amountKobo)} paid now` : ""}`
      : "";
  await logActivity(tx, {
    shopId,
    actor: user,
    action: data.paid ? "sale.paid" : data.credit ? "sale.credit" : "sale.invoiced",
    entityType: "invoice",
    entityId: created.id,
    summary: `${data.paid || data.credit ? "Sold" : "Sent invoice for"} ${itemCount} item${itemCount === 1 ? "" : "s"} — ${naira(totals.totalKobo)}${how} · ${docLabel(
      created
    )}${customer ? ` · ${customer.name}` : ""}${approver ? ` · approved by ${approver.name || approver.phone}` : ""}`,
    data: {
      totalKobo: totals.totalKobo,
      discountKobo: totals.discountKobo,
      ...(data.paid && { method: data.paid.method }),
      ...(forcedShortages.length && { soldBeyondStock: forcedShortages.map((s) => s.name) }),
      ...(approver && { approvedById: approver.id }),
    },
  });
  if (result.status === "PAID") await alerts.salePaid(tx, result, user);
  else await alerts.invoiceCreated(tx, result, user);
  return result;
};

// Staff only see sales they recorded themselves.
const loadInvoice = async (shopId, invoiceId, userId, permission) => {
  const { role } = await getShopAccess(shopId, userId, permission);
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: documentInclude });
  if (!invoice || invoice.shopId !== shopId) throw new AppError(404, "Invoice not found");
  const visible = can(role, "sale.viewAll") || invoice.createdById === userId || (invoice.source === "STOREFRONT" && can(role, "order.manage"));
  if (!visible) throw new AppError(404, "Invoice not found");
  return { invoice, role };
};

const getOwnedInvoice = async (shopId, invoiceId, userId) => {
  const { invoice, role } = await loadInvoice(shopId, invoiceId, userId, "shop.view");
  return forRole(invoice, role);
};

const payInvoice = async (shopId, invoiceId, user, { method, force, toShopAccount }) => {
  const { invoice, role } = await loadInvoice(shopId, invoiceId, user.id, "sale.pay");
  if (invoice.status !== "UNPAID") throw new AppError(400, `This invoice is already ${invoice.status.toLowerCase()}`);
  const paid = await prisma.$transaction(async (tx) => {
    // Re-read inside the transaction so two taps on "Mark as paid" can't both succeed.
    const fresh = await tx.invoice.updateMany({ where: { id: invoice.id, status: "UNPAID" }, data: { updatedAt: new Date() } });
    if (fresh.count === 0) throw new AppError(409, "This invoice was just updated. Refresh and try again.");
    // A credit sale's goods already left; only a plain invoice still needs the stock.
    if (!invoice.creditAt) await assertNoShortage(tx, invoice.items, force);
    const result = await markPaidInTx(tx, invoice, method, user, new Date(), toShopAccount);
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "sale.paid",
      entityType: "invoice",
      entityId: invoice.id,
      summary: `Marked ${docLabel(invoice)} paid — ${naira(invoice.totalKobo)} (${method.toLowerCase()})`,
      data: { totalKobo: Number(invoice.totalKobo), method },
    });
    await alerts.salePaid(tx, result, user);
    return result;
  });
  return forRole(paid, role);
};

const cancelInvoice = async (shopId, invoiceId, user) => {
  const { invoice, role } = await loadInvoice(shopId, invoiceId, user.id, "sale.cancel");
  const cancelled = await prisma.$transaction((tx) => cancelInTx(tx, invoice, user));
  return forRole(cancelled, role);
};

// Cancels inside the caller's transaction. The row lock means the status read here is current, so
// two cancels can't both return stock and a sale paid a moment ago still gets its stock back.
const cancelInTx = async (tx, invoice, user, { note } = {}) => {
  const shopId = invoice.shopId;
  const row = await lockInvoice(tx, invoice.id);
  if (!row) throw new AppError(404, "Invoice not found");
  if (row.status === "CANCELLED") throw new AppError(400, "This invoice is already cancelled");
  const wasPaid = row.status === "PAID";
  // Stock went out on payment or, for credit sales, when the customer took the goods.
  if (wasPaid || row.creditAt) await returnStock(tx, invoice, user.id);
  const partPaid = !wasPaid && row.paidKobo > 0n ? row.paidKobo : 0n;
  // Stock kept aside for this order is free again.
  await tx.stockHold.deleteMany({ where: { invoiceId: invoice.id } });
  await loyalty.returnRewardInTx(tx, invoice.id);
  // Money paid online goes back the same way (sent by the payments worker).
  const online = await tx.paymentAttempt.findMany({ where: { invoiceId: invoice.id, status: "SUCCESS" }, select: { reference: true, amountKobo: true } });
  const refunded = new Set((await tx.refund.findMany({ where: { invoiceId: invoice.id }, select: { reference: true } })).map((r) => r.reference));
  const toRefund = online.filter((a) => !refunded.has(a.reference));
  if (toRefund.length) {
    await tx.refund.createMany({ data: toRefund.map((a) => ({ shopId, invoiceId: invoice.id, amountKobo: a.amountKobo, reference: a.reference, createdById: user.id })) });
  }
  const onlineRefund = toRefund.reduce((s, a) => s + a.amountKobo, 0n);
  const result = await tx.invoice.update({
    where: { id: invoice.id },
    data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: user.id },
    include: documentInclude,
  });
  await logActivity(tx, {
    shopId,
    actor: user,
    action: "sale.cancelled",
    entityType: "invoice",
    entityId: invoice.id,
    summary: `Cancelled ${docLabel(invoice)} — ${naira(invoice.totalKobo)}${wasPaid || row.creditAt ? ", stock returned" : ""}${
      onlineRefund ? `, ${naira(onlineRefund)} paid online refunded to the buyer` : partPaid ? `, ${naira(partPaid)} already paid to refund` : ""
    }${note ? ` · ${note}` : ""}`,
    data: { totalKobo: Number(invoice.totalKobo), wasPaid, ...(partPaid && { refundKobo: Number(partPaid) }) },
  });
  await alerts.saleCancelled(tx, result, user, wasPaid);
  return result;
};

// Money towards a credit sale. Completes it (receipt) when the balance reaches zero.
const recordPayment = async (shopId, invoiceId, user, input) => {
  const { invoice, role } = await loadInvoice(shopId, invoiceId, user.id, "sale.pay");
  if (!invoice.creditAt) throw new AppError(400, "Part payments are for credit sales. Mark this invoice paid instead.");
  const result = await prisma.$transaction(async (tx) => {
    const row = await lockInvoice(tx, invoice.id);
    if (row.status !== "UNPAID") throw new AppError(409, `This sale is already ${row.status.toLowerCase()}`);
    const left = row.totalKobo - row.paidKobo;
    if (BigInt(input.amountKobo) > left) throw new AppError(400, `That's more than they owe. Only ${naira(left)} is left.`);
    const { invoice: updated, completed } = await addPaymentInTx(tx, invoice, input, user);
    const remaining = left - BigInt(input.amountKobo);
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "sale.payment",
      entityType: "invoice",
      entityId: invoice.id,
      summary: `Received ${naira(input.amountKobo)} (${input.method.toLowerCase()}) for ${docLabel(invoice)}${
        invoice.customerName ? ` from ${invoice.customerName}` : ""
      } · ${completed ? "paid in full" : `${naira(remaining)} left`}`,
      data: { amountKobo: input.amountKobo, method: input.method, completed },
    });
    if (completed) await alerts.salePaid(tx, updated, user);
    else await alerts.invoiceCreated(tx, updated, user);
    return updated;
  });
  return forRole(result, role);
};

// The owner or a manager ticks a bank transfer once the money shows in the account.
const confirmTransfer = async (shopId, invoiceId, user) => {
  const { invoice, role } = await loadInvoice(shopId, invoiceId, user.id, "sale.confirmTransfer");
  if (invoice.status !== "PAID" || invoice.paymentMethod !== "TRANSFER") throw new AppError(400, "Only paid bank transfers can be confirmed");
  // Nobody ticks these by hand: the bank tells Afia when the money lands, or it's matched on Payments.
  if (invoice.toShopAccount) throw new AppError(400, "This transfer went to your Afia account number. It confirms by itself when the money lands, or match it under Payments.");
  const updated = await prisma.$transaction(async (tx) => {
    const { count } = await tx.invoice.updateMany({
      where: { id: invoice.id, status: "PAID", transferConfirmedAt: null },
      data: { transferConfirmedAt: new Date(), transferConfirmedById: user.id },
    });
    if (count === 0) throw new AppError(409, "This transfer was already confirmed");
    const result = await tx.invoice.findUnique({ where: { id: invoice.id }, include: documentInclude });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "sale.transferConfirmed",
      entityType: "invoice",
      entityId: invoice.id,
      summary: `Confirmed transfer received for ${invoice.receiptRef} — ${naira(invoice.totalKobo)}`,
    });
    await alerts.invoiceCreated(tx, result, user);
    return result;
  });
  return forRole(updated, role);
};

const OPEN_ORDER = ["NEW", "CONFIRMED", "ON_THE_WAY", "READY_FOR_PICKUP"];
// An online order nobody has paid for yet (checkout abandoned or still paying) isn't a sale.
const NOT_ABANDONED = { NOT: { payOnline: true, paidKobo: 0 } };
// Storefront orders still to be handed over. Paid-online orders stay open until delivered or
// collected. Used by the Orders list and its badge, so the two always agree.
const openOrdersWhere = (shopId) => ({
  shopId,
  source: "STOREFRONT",
  status: { not: "CANCELLED" },
  orderStatus: { in: OPEN_ORDER },
  AND: [NOT_ABANDONED, { OR: [{ status: "UNPAID" }, { payOnline: true }] }],
});
// Paid by transfer, money not yet seen in the account.
const UNCONFIRMED_TRANSFER = { status: "PAID", paymentMethod: "TRANSFER", transferConfirmedAt: null };
// The ones a person has to check: sent to the trader's own account, not the shop's Afia account.
const TRANSFER_TO_CHECK = { ...UNCONFIRMED_TRANSFER, toShopAccount: false };

const listInvoices = async (shopId, userId, { status, q, cursor, limit, unconfirmed, owing, orders }) => {
  const { role } = await getShopAccess(shopId, userId, orders ? "order.manage" : "shop.view");
  // A number search: the full number (spaces or dashes ignored) or any part of it, e.g. "004".
  // A full number always starts with a letter (I, O, R), so a typed 0 or 1 there means O or I.
  const ref = q ? q.replace(/[\s-]/g, "").toUpperCase().replace(/^0(?=[A-HJ-NP-Z2-9]{4}\d{11,}$)/, "O").replace(/^1(?=[A-HJ-NP-Z2-9]{4}\d{11,}$)/, "I") : "";
  const byRef = /^[A-Z0-9]{3,20}$/.test(ref) && /\d/.test(ref);
  const where = {
    shopId,
    // Storefront orders: everyone who handles orders sees all of them.
    ...(orders ? { source: "STOREFRONT" } : !can(role, "sale.viewAll") && { createdById: userId }),
    // Open: still to be handed over (see openOrdersWhere).
    ...(orders === "open" && { status: openOrdersWhere(shopId).status, orderStatus: openOrdersWhere(shopId).orderStatus }),
    ...(status && { status }),
    ...(unconfirmed && UNCONFIRMED_TRANSFER),
    ...(owing && { status: "UNPAID", creditAt: { not: null } }),
    AND: [
      ...(orders === "open" ? openOrdersWhere(shopId).AND : [NOT_ABANDONED]),
      ...(orders === "done" ? [{ OR: [{ status: "CANCELLED" }, { orderStatus: "COMPLETED" }, { status: "PAID", payOnline: false }] }] : []),
      ...(q ? [{ OR: [
        { customerName: { contains: q, mode: "insensitive" } },
        { customerPhone: { contains: q.replace(/^0/, "") } },
        ...(byRef ? [{ invoiceRef: { contains: ref } }, { receiptRef: { contains: ref } }] : []),
      ] }] : []),
    ],
  };
  const invoices = await prisma.invoice.findMany({
    where,
    orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    include: { _count: { select: { items: true } }, createdBy: personSelect },
  });
  const hasMore = invoices.length > limit;
  return { invoices: invoices.slice(0, limit), nextCursor: hasMore ? invoices[limit - 1].id : null };
};

const listCustomers = async (shopId, userId, q) => {
  await getShopAccess(shopId, userId, "customer.view");
  return prisma.customer.findMany({
    where: {
      shopId,
      ...(q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q.replace(/^0/, "") } }, { email: { contains: q.toLowerCase() } }] }),
    },
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: { id: true, name: true, phone: true, email: true, _count: { select: { invoices: true } } },
  });
};

const getPublicDocument = async (token) => {
  const invoice = await prisma.invoice.findUnique({
    where: { publicToken: token },
    include: {
      items: { orderBy: { position: "asc" }, select: { description: true, unitPriceKobo: true, quantity: true, lineTotalKobo: true } },
      shop: {
        select: {
          name: true, slug: true, phone: true, whatsapp: true, logoUrl: true, addressLine: true, building: true,
          floor: true, line: true, shopNumber: true, area: true, landmark: true, type: true, subdomain: true,
        },
      },
      createdBy: { select: { name: true } },
      payments: { orderBy: { receivedAt: "asc" }, select: { amountKobo: true, method: true, receivedAt: true } },
      // Where the rider is (no rider link here, and the rider's phone only until delivered).
      delivery: { select: { status: true, riderName: true, riderPhone: true, assignedAt: true, pickedUpAt: true, deliveredAt: true } },
    },
  });
  if (!invoice) throw new AppError(404, "Document not found");
  if (invoice.delivery?.status === "DELIVERED") invoice.delivery.riderPhone = null;
  const {
    id, shopId, customerId, publicToken, createdAt, updatedAt, createdById, paidById, cancelledById, createdBy,
    approvedById, transferConfirmedById, remindedAt, clientRef, deliveryAddress, buyerNote, offerId, ...rest
  } = invoice;
  return { ...rest, servedBy: createdBy?.name ?? null };
};

const adjustStock = async (shopId, productId, user, input) => {
  await getShopAccess(shopId, user.id, "stock.adjust");
  return prisma.$transaction((tx) => adjustStockInTx(tx, shopId, productId, user, input));
};

// Changes stock inside the caller's transaction, locking the row so concurrent changes add up.
const adjustStockInTx = async (tx, shopId, productId, user, { change, reason, note, variantId }) => {
  const product = await lockProduct(tx, productId);
  if (!product || product.shopId !== shopId) throw new AppError(404, "Product not found");
  const variants = await tx.productVariant.findMany({ where: { productId, isActive: true }, select: { id: true, name: true } });

  let current = product.quantity;
  let label = "";
  if (variants.length || variantId) {
    if (!variantId) throw new AppError(400, "Choose which variant's stock to change");
    const row = await lockVariant(tx, variantId);
    if (!row || row.productId !== productId) throw new AppError(404, "Variant not found");
    current = row.quantity;
    label = ` — ${variants.find((v) => v.id === variantId)?.name ?? "variant"}`;
  }
  if (current + change < 0) throw new AppError(400, `Only ${current} in stock`);

  await moveStock(tx, { productId, variantId: variantId ?? null, change, reason, note: note || null, userId: user.id });
  const updated = await tx.product.findUnique({
    where: { id: productId },
    include: { variants: { orderBy: { position: "asc" } } },
  });
  await logActivity(tx, {
    shopId,
    actor: user,
    action: "stock.adjusted",
    entityType: "product",
    entityId: productId,
    summary: `${reason === "RESTOCK" ? "New stock" : "Stock adjusted"}: ${updated.name}${label} ${change > 0 ? "+" : ""}${change} (now ${
      current + change
    })${note ? ` · ${note}` : ""}`,
    data: { change, reason, variantId: variantId ?? null },
  });
  return updated;
};

module.exports = {
  openOrdersWhere,
  UNCONFIRMED_TRANSFER,
  TRANSFER_TO_CHECK,
  NOT_ABANDONED,
  lockInvoice,
  markPaidInTx,
  addPaymentInTx,
  takeStock,
  computeTotals,
  buildLines,
  quantitiesByProduct,
  quantitiesByStockItem,
  createInvoice,
  prepareSale,
  assertNoShortage,
  recordSale,
  assertShopTrading,
  loadInvoice,
  forRole,
  cancelInTx,
  adjustStockInTx,
  lockProduct,
  lockVariant,
  moveStock,
  documentInclude,
  docLabel,
  getOwnedInvoice,
  payInvoice,
  cancelInvoice,
  confirmTransfer,
  recordPayment,
  listInvoices,
  listCustomers,
  getPublicDocument,
  adjustStock,
};
