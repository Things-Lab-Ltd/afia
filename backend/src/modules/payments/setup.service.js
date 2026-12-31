const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { gateway, enabled, feeBps, payoutReady } = require("./gateway");
const { kycProvider, sandboxKey } = require("./kycProvider");
const { notify } = require("../notifications/notification.service");

// ---------- Banks and payout account ----------

let banksCache = null;
const listBanks = async () => {
  const g = gateway();
  if (!g) throw new AppError(503, "Online payments aren't switched on yet");
  if (!banksCache || banksCache.at < Date.now() - 86_400_000) banksCache = { at: Date.now(), banks: await g.listBanks() };
  return banksCache.banks;
};

// needsUpdate: saved with an earlier payment provider, so it has to be saved again to take payments.
const payoutView = (p) => (p ? { bankCode: p.bankCode, bankName: p.bankName, accountNumber: p.accountNumber, accountName: p.accountName, needsUpdate: !payoutReady(p) } : null);

// What the owner sees on the Payments screen.
const paymentSettings = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "shop.edit");
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    select: {
      cardPayments: true,
      layaway: true,
      layawayDays: true,
      layawayMinBps: true,
      kycStatus: true,
      payout: true,
      dedicatedAccount: { select: { accountNumber: true, accountName: true, bankName: true, active: true } },
      kycChecks: { orderBy: { createdAt: "desc" }, take: 1, select: { kind: true, status: true, idLast4: true, failureReason: true, createdAt: true } },
    },
  });
  return {
    available: enabled(),
    cardPayments: shop.cardPayments,
    layaway: shop.layaway,
    layawayDays: shop.layawayDays,
    layawayMinBps: shop.layawayMinBps,
    kycStatus: shop.kycStatus,
    // "manual": no ID-check partner yet, so a submission is a request Afia reviews by hand.
    idChecks: kycProvider() ? "auto" : "manual",
    lastCheck: shop.kycChecks[0] ?? null,
    payout: payoutView(shop.payout),
    dedicatedAccount: shop.dedicatedAccount,
    // Shop account numbers: only where the provider offers them. Bachs needs the owner's BVN.
    accountNumbers: Boolean(gateway()?.createDedicatedAccount),
    accountNeedsBvn: gateway()?.name === "bachs",
    feeBps: feeBps(),
  };
};

// Checks the account name with the bank, then sets up (or updates) the shop's account at the payment
// provider: a Bachs connected account paid out to this bank (a Paystack subaccount before).
const setPayout = async (shopId, user, { bankCode, accountNumber }) => {
  await getShopAccess(shopId, user.id, "shop.edit");
  await limit(`payout:${shopId}`, 10, 3_600_000, "Too many tries. Try again later.");
  const g = gateway();
  if (!g) throw new AppError(503, "Online payments aren't switched on yet");
  const bank = (await listBanks()).find((b) => b.code === bankCode);
  if (!bank) throw new AppError(400, "Choose your bank from the list");
  const accountName = await g.resolveAccount(accountNumber, bankCode);
  if (!accountName) throw new AppError(400, "That account number wasn't found at that bank");
  const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { name: true, payout: true, owner: { select: { name: true, email: true } } } });
  // One made with another provider is replaced, not updated.
  const subaccountCode = await g.savePayout({
    code: shop.payout?.provider === g.name ? shop.payout.subaccountCode : null,
    shopId,
    shopName: shop.name,
    owner: shop.owner,
    bankCode,
    accountNumber,
    percentage: feeBps() / 100,
  });
  const data = { bankCode, bankName: bank.name, accountNumber, accountName, subaccountCode, provider: g.name };
  const payout = await prisma.$transaction(async (tx) => {
    const row = await tx.shopPayout.upsert({ where: { shopId }, create: { shopId, ...data }, update: data });
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "payments.payout",
      entityType: "shop",
      entityId: shopId,
      summary: `Payout account set to ${bank.name} ····${accountNumber.slice(-4)} (${accountName})`,
    });
    return row;
  });
  return payoutView(payout);
};

// ---------- Verified seller ----------

const words = (s) => new Set(String(s ?? "").toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 1));
// The record's first and last names both appear in the name the owner uses on Afia.
const namesMatch = (record, profileName) => {
  const mine = words(profileName);
  return [...words(record.firstName)].some((w) => mine.has(w)) && [...words(record.lastName)].some((w) => mine.has(w));
};
const idHash = (kind, number) => {
  // Its own secret in production, so rotating another secret never breaks matching.
  const key = process.env.KYC_HASH_SECRET || (process.env.NODE_ENV === "production" ? null : process.env.OTP_SECRET);
  if (!key) throw new Error("KYC_HASH_SECRET is not set");
  return crypto.createHmac("sha256", key).update(`${kind}:${number.toUpperCase()}`).digest("hex");
};

// The first and last words of the profile name (a full name is needed to compare with the ID).
const splitName = (name) => {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.length > 1 ? parts[parts.length - 1] : "" };
};

const verifyIdentity = async (shopId, user, { kind, number: typed, companyType }) => {
  // CAC numbers go to the records as digits only; the RC/BN/IT prefix is the companyType.
  const number = kind === "CAC" ? typed.replace(/^(RC|BN|IT)/, "") : typed;
  const { shop } = await getShopAccess(shopId, user.id, "shop.edit");
  await limit(`kyc:${shopId}`, 5, 86_400_000, "Too many ID checks today. Try again tomorrow.");
  const provider = kycProvider();
  const owner = await prisma.user.findUnique({ where: { id: user.id }, select: { name: true, phone: true } });
  const names = splitName(owner.name);
  if (kind !== "CAC" && (!names.firstName || !names.lastName)) throw new AppError(400, "Add your full name (first and last) to your profile first, as it is on your ID");
  const full = await prisma.shop.findUnique({ where: { id: shopId }, select: { name: true } });
  // RC 1234 and BN 1234 are different registrations, so the type is part of a CAC's fingerprint.
  const hashOf = () => idHash(kind === "CAC" ? `CAC:${companyType}` : kind, number);
  // By hand, a missing fingerprint secret isn't fatal: the fingerprint only spots reused IDs.
  if (!provider) return requestManualCheck({ shopId, shop, user, owner, shopName: full.name, kind, companyType, number, hash: process.env.KYC_HASH_SECRET || process.env.NODE_ENV !== "production" ? hashOf() : null });
  const hash = hashOf();

  // The same ID on a suspended shop isn't accepted again without Afia looking at it.
  const reused = await prisma.shopKyc.findFirst({ where: { idHash: hash, status: "VERIFIED", shop: { status: "SUSPENDED" } }, select: { id: true } });
  const record = await provider.lookup({ kind, number, companyType, ...names, shopName: full.name });
  let status = "VERIFIED";
  let reason = null;
  if (!record.found) [status, reason] = ["FAILED", `That ${kind} wasn't found`];
  else if (kind === "CAC") {
    if (!record.businessName) [status, reason] = ["FAILED", "That business wasn't found"];
  } else if (!record.firstName && !record.lastName) {
    // Found, but the record came back without names to compare: Afia looks at it.
    [status, reason] = ["PENDING", "Afia will check this one by hand"];
  } else if (!(sandboxKey() || namesMatch(record, owner.name))) {
    // (Prembly's sandbox answers with one sample person, so on staging the names aren't compared.)
    [status, reason] = ["FAILED", `The name on the ${kind} doesn't match your profile name`];
  }
  if (status === "VERIFIED" && reused) [status, reason] = ["PENDING", "Afia will check this one by hand"];

  const nameOnRecord = kind === "CAC" ? record.businessName ?? null : [record.firstName, record.lastName].filter(Boolean).join(" ") || null;
  return prisma.$transaction(async (tx) => {
    const check = await tx.shopKyc.create({
      data: { shopId, kind, companyType: kind === "CAC" ? companyType : null, consentAt: new Date(), status, idLast4: number.slice(-4), idHash: hash, nameOnRecord, providerRef: record.providerRef ?? null, failureReason: reason, decidedAt: status === "PENDING" ? null : new Date() },
      select: { kind: true, status: true, idLast4: true, failureReason: true, createdAt: true },
    });
    // A failed try never undoes an earlier success.
    if (status !== "FAILED" || shop.kycStatus !== "VERIFIED") {
      await tx.shop.update({ where: { id: shopId }, data: { kycStatus: status === "FAILED" && shop.kycStatus === "VERIFIED" ? "VERIFIED" : status } });
    }
    await logActivity(tx, { shopId, actor: user, action: "payments.kyc", entityType: "shop", entityId: shopId, summary: `${kind} check ····${number.slice(-4)}: ${status.toLowerCase()}${reason ? ` (${reason})` : ""}` });
    return check;
  });
};

// No ID-check partner yet (no Prembly key): the submission waits for Afia to check it by hand. Only the
// last 4 digits and a fingerprint are kept, as with automatic checks; Afia contacts the owner to confirm.
const requestManualCheck = async ({ shopId, shop, user, owner, shopName, kind, companyType, number, hash }) => {
  if (shop.kycStatus === "VERIFIED") throw new AppError(400, "You're already verified");
  if (shop.kycStatus === "PENDING") throw new AppError(409, "Your request is with Afia already. We'll tell you when it's done.");
  return prisma.$transaction(async (tx) => {
    const check = await tx.shopKyc.create({
      data: { shopId, kind, companyType: kind === "CAC" ? companyType : null, consentAt: new Date(), status: "PENDING", idLast4: number.slice(-4), idHash: hash, nameOnRecord: null, providerRef: null, failureReason: "Afia will check this by hand", decidedAt: null },
      select: { kind: true, status: true, idLast4: true, failureReason: true, createdAt: true },
    });
    await tx.shop.update({ where: { id: shopId }, data: { kycStatus: "PENDING" } });
    await logActivity(tx, { shopId, actor: user, action: "payments.kyc", entityType: "shop", entityId: shopId, summary: `Asked Afia to verify (${kind} ····${number.slice(-4)})` });
    const admins = (await tx.user.findMany({ where: { role: "ADMIN" }, select: { id: true }, take: 50 })).map((u) => u.id);
    if (admins.length) {
      await notify(tx, { userIds: admins, type: "admin.kyc", title: `Verify: ${shopName}`, body: `${owner.name ?? "The owner"} sent their ${kind} (····${number.slice(-4)})${owner.phone ? ` · ${owner.phone}` : ""}`, url: "/admin/trust" });
    }
    return check;
  });
};

// Admin decides a check that needs a person (or overturns one).
const adminDecideKyc = async (shopId, admin, { status, reason }) => {
  const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { id: true } });
  if (!shop) throw new AppError(404, "Shop not found");
  return prisma.$transaction(async (tx) => {
    const last = await tx.shopKyc.findFirst({ where: { shopId }, orderBy: { createdAt: "desc" } });
    if (last?.status === "PENDING") await tx.shopKyc.update({ where: { id: last.id }, data: { status, failureReason: reason ?? null, decidedAt: new Date() } });
    const updated = await tx.shop.update({ where: { id: shopId }, data: { kycStatus: status, ...(status !== "VERIFIED" && { cardPayments: false }) }, select: { kycStatus: true } });
    await logActivity(tx, { shopId, actor: admin, action: "admin.kyc", entityType: "shop", entityId: shopId, summary: `Afia marked the seller ${status.toLowerCase()}${reason ? `: ${reason}` : ""}` });
    // The owner hears the decision (they may be waiting to take online payments).
    const owner = await tx.shop.findUnique({ where: { id: shopId }, select: { ownerId: true } });
    await notify(tx, {
      userIds: [owner.ownerId],
      shopId,
      type: "shop.kyc",
      title: status === "VERIFIED" ? "You're verified" : "We couldn't verify you",
      body: status === "VERIFIED" ? "Add your bank account to start taking payments online." : reason || "Check your details and try again.",
      url: "/dashboard/payments",
    });
    return updated;
  });
};

// ---------- Switching online payments on ----------

const setPaymentOptions = async (shopId, user, input) => {
  await getShopAccess(shopId, user.id, "shop.edit");
  const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { kycStatus: true, cardPayments: true, payout: { select: { subaccountCode: true, provider: true } } } });
  const wantsOnline = input.cardPayments ?? shop.cardPayments;
  if (input.cardPayments || input.layaway) {
    if (!enabled()) throw new AppError(503, "Online payments aren't switched on yet");
    if (shop.kycStatus !== "VERIFIED") throw new AppError(400, "Verify your identity first");
    if (!payoutReady(shop.payout)) throw new AppError(400, shop.payout ? "Save your bank account again to keep taking online payments" : "Add the bank account to pay you into first");
  }
  if (input.layaway && !wantsOnline) throw new AppError(400, "Pay small small needs online payments on");
  const updated = await prisma.shop.update({
    where: { id: shopId },
    // Online payments off takes pay small small with it.
    data: { ...input, ...(wantsOnline === false && { layaway: false }) },
    select: { cardPayments: true, layaway: true, layawayDays: true, layawayMinBps: true },
  });
  await logActivity(null, {
    shopId,
    actor: user,
    action: "payments.options",
    entityType: "shop",
    entityId: shopId,
    summary: `Online payments ${updated.cardPayments ? "on" : "off"}; pay small small ${updated.layaway ? `on (${updated.layawayMinBps / 100}% first, ${updated.layawayDays} days)` : "off"}`,
  });
  return updated;
};

module.exports = { listBanks, paymentSettings, setPayout, verifyIdentity, adminDecideKyc, setPaymentOptions, namesMatch };
