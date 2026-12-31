const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { limit } = require("../../utils/rateLimit");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { notify, signal, shopRecipients } = require("../notifications/notification.service");
const { gateway, payoutReady } = require("./gateway");

// The shop's own account number (item 34). Money sent to it arrives by webhook and confirms the
// waiting transfer sale of the same amount; if none or several fit, the seller picks.

const SYSTEM = { id: null, name: "Bank transfer" };
const MATCH_WINDOW_MS = 7 * 86_400_000;
const rct = (invoice) => invoice.receiptRef;

const createAccount = async (shopId, user) => {
  await getShopAccess(shopId, user.id, "shop.edit");
  await limit(`dva:${shopId}`, 5, 86_400_000, "Too many tries today. Try again tomorrow.");
  const g = gateway();
  if (!g) throw new AppError(503, "Online payments aren't switched on yet");
  if (!g.createDedicatedAccount) throw new AppError(400, "Shop account numbers aren't available yet. They're coming soon.");
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    select: { kycStatus: true, phone: true, owner: { select: { name: true } }, payout: { select: { subaccountCode: true, provider: true } }, dedicatedAccount: true },
  });
  if (shop.kycStatus !== "VERIFIED") throw new AppError(400, "Verify your identity first");
  if (!payoutReady(shop.payout)) throw new AppError(400, "Add the bank account to pay you into first");
  if (shop.dedicatedAccount?.accountNumber) throw new AppError(409, "This shop already has an account number");
  const [firstName, ...rest] = (shop.owner.name || "Afia Seller").split(/\s+/);
  const created = await g.createDedicatedAccount({
    email: `shop-${shopId}@${process.env.PAY_EMAIL_DOMAIN || "buyers.afia.ng"}`,
    firstName,
    lastName: rest.join(" ") || firstName,
    phone: shop.phone,
    subaccount: shop.payout.subaccountCode,
  });
  // Paystack may assign the number a moment later (dedicatedaccount.assign.success).
  const data = { customerCode: created.customerCode, accountNumber: created.accountNumber, accountName: created.accountName, bankName: created.bankName, active: created.active };
  const row = await prisma.dedicatedAccount.upsert({ where: { shopId }, create: { shopId, ...data }, update: data });
  await logActivity(null, { shopId, actor: user, action: "payments.account", entityType: "shop", entityId: shopId, summary: row.accountNumber ? `Shop account number created: ${row.bankName} ${row.accountNumber}` : "Shop account number requested" });
  return { accountNumber: row.accountNumber, accountName: row.accountName, bankName: row.bankName, active: row.active };
};

// Webhook: the number was assigned after the request.
const accountAssigned = async (data) => {
  const code = data?.customer?.customer_code;
  const acct = data?.dedicated_account;
  if (!code || !acct?.account_number) return null;
  await prisma.dedicatedAccount.updateMany({
    where: { customerCode: String(code) },
    data: { accountNumber: String(acct.account_number), accountName: acct.account_name ?? null, bankName: acct.bank?.name ?? null, active: true },
  });
  return null;
};

// Confirms a waiting transfer sale with this money, inside the caller's transaction.
const matchInTx = async (tx, transfer, invoiceId) => {
  const { count } = await tx.invoice.updateMany({
    where: { id: invoiceId, shopId: transfer.shopId, status: "PAID", paymentMethod: "TRANSFER", transferConfirmedAt: null },
    data: { transferConfirmedAt: new Date(), transferConfirmedById: null },
  });
  if (!count) return false;
  const claimed = await tx.incomingTransfer.updateMany({ where: { id: transfer.id, invoiceId: null }, data: { invoiceId, matchedAt: new Date() } });
  if (!claimed.count) throw new AppError(409, "This money was already matched");
  return true;
};

// Webhook: money arrived in a shop's account number.
const recordIncoming = async (data) => {
  const code = data?.customer?.customer_code;
  const account = code ? await prisma.dedicatedAccount.findUnique({ where: { customerCode: String(code) }, select: { shopId: true } }) : null;
  if (!account) return null;
  // Signed webhook, but money is only recorded after asking Paystack directly.
  const verified = await gateway().verify({ reference: String(data.reference) });
  if (verified.status !== "SUCCESS") return null;
  const amount = BigInt(verified.amountKobo);
  const auth = data.authorization ?? {};
  await prisma.$transaction(async (tx) => {
    const existing = await tx.incomingTransfer.findUnique({ where: { providerRef: String(data.reference) } });
    if (existing) return;
    const transfer = await tx.incomingTransfer.create({
      data: {
        shopId: account.shopId,
        providerRef: String(data.reference),
        amountKobo: amount,
        senderName: auth.sender_name ? String(auth.sender_name).slice(0, 120) : null,
        senderBank: auth.sender_bank ? String(auth.sender_bank).slice(0, 120) : null,
        narration: auth.narration ? String(auth.narration).slice(0, 200) : null,
        receivedAt: verified.paidAt ?? new Date(),
      },
    });
    // Exactly one waiting transfer sale of this amount (recent): that's it. Lock them so two
    // transfers of the same amount arriving together don't both pick the same sale.
    const candidates = await tx.$queryRaw`
      SELECT id, "receiptNumber", "receiptRef" FROM "Invoice"
      WHERE "shopId" = ${account.shopId} AND status = 'PAID' AND "paymentMethod" = 'TRANSFER'
        AND "transferConfirmedAt" IS NULL AND "totalKobo" = ${amount} AND "toShopAccount"
        AND "paidAt" > ${new Date(Date.now() - MATCH_WINDOW_MS)}
      ORDER BY "paidAt" DESC LIMIT 2 FOR UPDATE`;
    const matched = candidates.length === 1 && (await matchInTx(tx, transfer, candidates[0].id));
    const from = transfer.senderName ? ` from ${transfer.senderName}` : "";
    await logActivity(tx, {
      shopId: account.shopId,
      actor: SYSTEM,
      action: matched ? "sale.transferConfirmed" : "payments.transferIn",
      entityType: matched ? "invoice" : "shop",
      entityId: matched ? candidates[0].id : account.shopId,
      summary: matched ? `${naira(amount)}${from} arrived — ${rct(candidates[0])} confirmed automatically` : `${naira(amount)}${from} arrived in the shop account — match it to a sale`,
    });
    const handlers = await shopRecipients(tx, account.shopId, "sale.confirmTransfer");
    await signal(tx, handlers, "sales", { shopId: account.shopId, ...(matched && { invoiceId: candidates[0].id }) });
    await notify(tx, {
      userIds: handlers,
      shopId: account.shopId,
      type: "transfer.received",
      title: `${naira(amount)} received${from}`,
      body: matched ? `${rct(candidates[0])} is confirmed.` : candidates.length ? "More than one sale is waiting for this amount. Choose which one." : "No transfer sale is waiting for this amount. Match it when you record the sale.",
      url: matched ? `/dashboard/sales/${candidates[0].id}` : "/dashboard/payments",
    });
  });
  return null;
};

// Money in the shop account not yet tied to a sale, and the sales it could be.
const listUnmatched = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "sale.confirmTransfer");
  const transfers = await prisma.incomingTransfer.findMany({
    where: { shopId, invoiceId: null },
    orderBy: { receivedAt: "desc" },
    take: 100,
    select: { id: true, amountKobo: true, senderName: true, senderBank: true, narration: true, receivedAt: true },
  });
  const waiting = await prisma.invoice.findMany({
    where: { shopId, status: "PAID", paymentMethod: "TRANSFER", transferConfirmedAt: null },
    orderBy: { paidAt: "desc" },
    take: 200,
    select: { id: true, receiptNumber: true, receiptRef: true, totalKobo: true, customerName: true, paidAt: true },
  });
  return { transfers, waiting };
};

const matchTransfer = async (shopId, transferId, invoiceId, user) => {
  await getShopAccess(shopId, user.id, "sale.confirmTransfer");
  return prisma.$transaction(async (tx) => {
    const transfer = await tx.incomingTransfer.findFirst({ where: { id: transferId, shopId } });
    if (!transfer) throw new AppError(404, "Transfer not found");
    if (transfer.invoiceId) throw new AppError(409, "This money was already matched");
    const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, shopId }, select: { id: true, totalKobo: true, receiptNumber: true, receiptRef: true } });
    if (!invoice) throw new AppError(404, "Sale not found");
    if (invoice.totalKobo !== transfer.amountKobo) throw new AppError(400, `The sale is ${naira(invoice.totalKobo)} but ${naira(transfer.amountKobo)} came in`);
    if (!(await matchInTx(tx, transfer, invoice.id))) throw new AppError(409, "That sale isn't waiting for a transfer");
    await tx.incomingTransfer.update({ where: { id: transfer.id }, data: { matchedById: user.id } });
    await tx.invoice.update({ where: { id: invoice.id }, data: { transferConfirmedById: user.id } });
    await logActivity(tx, { shopId, actor: user, action: "sale.transferConfirmed", entityType: "invoice", entityId: invoice.id, summary: `Matched ${naira(transfer.amountKobo)}${transfer.senderName ? ` from ${transfer.senderName}` : ""} to ${rct(invoice)}` });
    await signal(tx, await shopRecipients(tx, shopId, "sale.confirmTransfer"), "sales", { shopId, invoiceId: invoice.id });
    return { ok: true };
  });
};

module.exports = { createAccount, accountAssigned, recordIncoming, listUnmatched, matchTransfer };
