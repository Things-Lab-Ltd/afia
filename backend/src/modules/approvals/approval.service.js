const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { logActivity } = require("../activity/activity.service");
const sales = require("../sales/invoice.service");
const { saleSchema, stockSchema } = require("./approval.schemas");
const { notify, signal, shopRecipients } = require("../notifications/notification.service");
const { preferencesFor } = require("../notifications/preferences");

// Approvers who haven't turned approval alerts off.
const approversToAlert = async (tx, shopId, exclude) => {
  const ids = await shopRecipients(tx, shopId, "approvals.decide", { exclude });
  const prefs = await preferencesFor(tx, shopId, ids);
  return ids.filter((id) => prefs.get(id).approvals);
};

// Open requests one person can have at a time, so a stuck phone can't flood the owner.
const MAX_PENDING_PER_PERSON = 20;

const personSelect = { select: { id: true, name: true, phone: true } };
const approvalInclude = {
  requestedBy: personSelect,
  decidedBy: personSelect,
  invoice: { select: { id: true, number: true, invoiceRef: true, receiptNumber: true, receiptRef: true, status: true, totalKobo: true } },
  product: { select: { id: true, name: true } },
};

const displayName = (user) => user.name || user.phone;

const assertUnderPendingCap = async (shopId, userId) => {
  const open = await prisma.approvalRequest.count({ where: { shopId, requestedById: userId, status: "PENDING" } });
  if (open >= MAX_PENDING_PER_PERSON) {
    throw new AppError(429, "You have too many requests waiting. Ask the owner to look at them first.");
  }
};

// Works out what is being asked and checks it could be done, without doing it.
const describeRequest = async (shopId, user, body) => {
  if (body.type === "SALE") {
    const { shop, role } = await getShopAccess(shopId, user.id, "sale.create");
    sales.assertShopTrading(shop);
    if (can(role, "sale.discount")) throw new AppError(400, "You can record this sale yourself");
    const { lines, totals, breaches } = await sales.prepareSale(shop, body.sale);
    if (!breaches.length) throw new AppError(400, "This sale doesn't need approval. Record it as normal.");
    if (body.sale.paid || body.sale.credit) await sales.assertNoShortage(prisma, lines, body.sale.force);
    const count = lines.reduce((n, l) => n + l.quantity, 0);
    return {
      payload: body.sale,
      reasons: breaches.map((b) => b.message),
      amountKobo: totals.totalKobo,
      summary: `${body.sale.paid ? "Sale" : body.sale.credit ? "Credit sale" : "Invoice"} of ${count} item${count === 1 ? "" : "s"} for ${naira(totals.totalKobo)}`,
    };
  }

  if (body.type === "CANCEL_SALE") {
    // sale.create, not sale.cancel: staff can only reach their own invoices this way.
    const { invoice, role } = await sales.loadInvoice(shopId, body.invoiceId, user.id, "sale.create");
    if (can(role, "sale.cancel")) throw new AppError(400, "You can cancel this invoice yourself");
    if (invoice.status === "CANCELLED") throw new AppError(400, "This invoice is already cancelled");
    const label = invoice.receiptRef ?? invoice.invoiceRef;
    return {
      payload: { invoiceId: invoice.id },
      reasons: [invoice.status === "PAID" ? "Cancelling a paid sale returns its stock" : "Cancelling an unpaid invoice"],
      amountKobo: Number(invoice.totalKobo),
      summary: `Cancel ${label} (${naira(invoice.totalKobo)})`,
      invoiceId: invoice.id,
    };
  }

  // STOCK_CHANGE
  const { role } = await getShopAccess(shopId, user.id, "product.view");
  if (can(role, "stock.adjust")) throw new AppError(400, "You can change this stock yourself");
  const product = await prisma.product.findFirst({
    where: { id: body.productId, shopId },
    select: { id: true, name: true, variants: { where: { isActive: true }, select: { id: true, name: true } } },
  });
  if (!product) throw new AppError(404, "Product not found");
  const { variantId, change } = body.stock;
  if (product.variants.length && !variantId) throw new AppError(400, "Choose which variant's stock to change");
  const variant = variantId ? product.variants.find((v) => v.id === variantId) : null;
  if (variantId && !variant) throw new AppError(404, "Variant not found");
  return {
    payload: body.stock,
    reasons: [change < 0 ? "Stock removed by staff" : "Stock added by staff"],
    amountKobo: null,
    summary: `Stock ${change > 0 ? "+" : ""}${change}: ${product.name}${variant ? ` — ${variant.name}` : ""}`,
    productId: product.id,
  };
};

const createRequest = async (shopId, user, body) => {
  await assertUnderPendingCap(shopId, user.id);
  const d = await describeRequest(shopId, user, body);
  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.approvalRequest.create({
        data: {
          shopId,
          type: body.type,
          requestedById: user.id,
          requestedByName: displayName(user),
          payload: d.payload,
          reasons: d.reasons,
          summary: d.summary,
          note: body.note || null,
          amountKobo: d.amountKobo,
          invoiceId: d.invoiceId ?? null,
          productId: d.productId ?? null,
        },
        include: approvalInclude,
      });
      await logActivity(tx, {
        shopId,
        actor: user,
        action: "approval.requested",
        entityType: "approval",
        entityId: created.id,
        summary: `Asked for approval: ${d.summary}${body.note ? ` · "${body.note}"` : ""}`,
        data: { type: body.type },
      });
      await notify(tx, {
        userIds: await approversToAlert(tx, shopId, [user.id]),
        shopId,
        type: "approval.requested",
        title: `${displayName(user)} needs your approval`,
        body: `${d.summary}${body.note ? ` · "${body.note}"` : ""}`,
        url: "/dashboard/approvals",
        data: { approvalId: created.id },
      });
      return created;
    });
  } catch (err) {
    // The partial unique index allows one open cancel request per invoice.
    if (err.code === "P2002") throw new AppError(409, "A cancel request for this invoice is already waiting");
    throw err;
  }
};

const loadRequest = async (shopId, approvalId) => {
  const request = await prisma.approvalRequest.findUnique({ where: { id: approvalId } });
  if (!request || request.shopId !== shopId) throw new AppError(404, "Request not found");
  return request;
};

// Marks the request decided, only if it is still pending. Two approvers tapping at once: one wins.
const claim = async (tx, request, status, user, note) => {
  const { count } = await tx.approvalRequest.updateMany({
    where: { id: request.id, status: "PENDING" },
    data: { status, decidedById: user?.id ?? null, decidedAt: new Date(), decisionNote: note || null },
  });
  if (count === 0) throw new AppError(409, "This request was already dealt with");
};

// Re-checks the stored payload. Rules may have changed since it was saved; stale requests fail here.
const reparse = (schema, payload) => {
  const result = schema.safeParse(payload);
  if (!result.success) throw new AppError(400, "This request can't be used any more. Reject it and ask for a new one.");
  return result.data;
};

// Tells the person who asked, and refreshes every approver's list (another approver may have it open).
const announceDecision = async (tx, request, user, status, note) => {
  if (request.requestedById && status !== "WITHDRAWN") {
    const verdict = status === "APPROVED" ? "Approved" : "Turned down";
    await notify(tx, {
      userIds: [request.requestedById],
      shopId: request.shopId,
      type: `approval.${status.toLowerCase()}`,
      title: `${verdict}: ${request.summary}`,
      body: `${displayName(user)}${note ? `: ${note}` : ` ${verdict.toLowerCase()} your request`}`,
      url: "/dashboard/approvals",
      data: { approvalId: request.id },
    });
  }
  await signal(tx, await shopRecipients(tx, request.shopId, "approvals.decide"), "approvals", { shopId: request.shopId, approvalId: request.id });
};

const approve = async (shopId, approvalId, user, { note } = {}) => {
  const { shop } = await getShopAccess(shopId, user.id, "approvals.decide");
  const request = await loadRequest(shopId, approvalId);
  if (request.status !== "PENDING") throw new AppError(409, "This request was already dealt with");
  if (request.requestedById === user.id) throw new AppError(403, "Someone else has to approve your own request");

  const requester = request.requestedById
    ? await prisma.user.findUnique({ where: { id: request.requestedById }, select: { id: true, name: true, phone: true } })
    : null;

  // Work done before the transaction: reading prices and stock levels. All writes happen inside it.
  let prepared = null;
  if (request.type === "SALE") {
    if (!requester) throw new AppError(400, "The staff account that asked no longer exists. Reject this request.");
    sales.assertShopTrading(shop);
    const sale = reparse(saleSchema, request.payload);
    prepared = { sale, ...(await sales.prepareSale(shop, sale)) };
  }

  const by = `requested by ${request.requestedByName}`;
  await prisma.$transaction(async (tx) => {
    await claim(tx, request, "APPROVED", user, note);

    if (request.type === "SALE") {
      const invoice = await sales.recordSale(tx, {
        shopId,
        lines: prepared.lines,
        totals: prepared.totals,
        data: prepared.sale,
        seller: requester,
        approver: user,
      });
      await tx.approvalRequest.update({ where: { id: request.id }, data: { invoiceId: invoice.id } });
    } else if (request.type === "CANCEL_SALE") {
      const invoice = await tx.invoice.findUnique({ where: { id: request.invoiceId ?? "" }, include: sales.documentInclude });
      if (!invoice || invoice.shopId !== shopId) throw new AppError(400, "That invoice no longer exists. Reject this request.");
      await sales.cancelInTx(tx, invoice, user, { note: `${by}${request.note ? `: ${request.note}` : ""}` });
    } else {
      if (!request.productId) throw new AppError(400, "That product no longer exists. Reject this request.");
      const stock = reparse(stockSchema, request.payload);
      await sales.adjustStockInTx(tx, shopId, request.productId, user, {
        ...stock,
        note: [stock.note || request.note, by].filter(Boolean).join(" · ").slice(0, 200),
      });
    }

    await logActivity(tx, {
      shopId,
      actor: user,
      action: "approval.approved",
      entityType: "approval",
      entityId: request.id,
      summary: `Approved ${request.requestedByName}'s request: ${request.summary}${note ? ` · ${note}` : ""}`,
      data: { type: request.type },
    });
    await announceDecision(tx, request, user, "APPROVED", note);
  });
  return getRequest(shopId, approvalId, user.id);
};

const reject = async (shopId, approvalId, user, { note }) => {
  await getShopAccess(shopId, user.id, "approvals.decide");
  const request = await loadRequest(shopId, approvalId);
  await prisma.$transaction(async (tx) => {
    await claim(tx, request, "REJECTED", user, note);
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "approval.rejected",
      entityType: "approval",
      entityId: request.id,
      summary: `Turned down ${request.requestedByName}'s request: ${request.summary} · ${note}`,
      data: { type: request.type },
    });
    await announceDecision(tx, request, user, "REJECTED", note);
  });
  return getRequest(shopId, approvalId, user.id);
};

// The person who asked can take it back while it's still waiting.
const withdraw = async (shopId, approvalId, user) => {
  await getShopAccess(shopId, user.id, "shop.view");
  const request = await loadRequest(shopId, approvalId);
  if (request.requestedById !== user.id) throw new AppError(404, "Request not found");
  await prisma.$transaction(async (tx) => {
    await claim(tx, request, "WITHDRAWN", user, null);
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "approval.withdrawn",
      entityType: "approval",
      entityId: request.id,
      summary: `Withdrew request: ${request.summary}`,
    });
    await announceDecision(tx, request, user, "WITHDRAWN", null);
  });
  return getRequest(shopId, approvalId, user.id);
};

// Approvers see every request in the shop; everyone else only their own.
const visibility = (role, userId) => (can(role, "approvals.decide") ? {} : { requestedById: userId });

const getRequest = async (shopId, approvalId, userId) => {
  const { role } = await getShopAccess(shopId, userId, "shop.view");
  const request = await prisma.approvalRequest.findFirst({
    where: { id: approvalId, shopId, ...visibility(role, userId) },
    include: approvalInclude,
  });
  if (!request) throw new AppError(404, "Request not found");
  return request;
};

const listRequests = async (shopId, userId, { status, cursor, limit }) => {
  const { role } = await getShopAccess(shopId, userId, "shop.view");
  const where = { shopId, ...visibility(role, userId), ...(status && { status }) };
  const [rows, pending] = await Promise.all([
    prisma.approvalRequest.findMany({
      where,
      // Waiting requests oldest first, so nothing sits forgotten; history newest first.
      orderBy: status === "PENDING" ? [{ createdAt: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: approvalInclude,
    }),
    prisma.approvalRequest.count({ where: { shopId, ...visibility(role, userId), status: "PENDING" } }),
  ]);
  const hasMore = rows.length > limit;
  return { requests: rows.slice(0, limit), nextCursor: hasMore ? rows[limit - 1].id : null, pending };
};

// Requests waiting that this person can see (all of them for those who decide, else their own).
const pendingCount = (shopId, role, userId) => prisma.approvalRequest.count({ where: { shopId, ...visibility(role, userId), status: "PENDING" } });

module.exports = { createRequest, approve, reject, withdraw, getRequest, listRequests, pendingCount, MAX_PENDING_PER_PERSON };
