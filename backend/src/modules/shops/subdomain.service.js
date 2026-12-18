const crypto = require("crypto");
const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { slugify } = require("../../utils/slug");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { limit } = require("../../utils/rateLimit");
const { looksLikeAfia } = require("../../utils/brandNames");

// Kept for Afia itself, for infrastructure, or because they'd mislead buyers.
const RESERVED = new Set(
  (
    "www api app admin dashboard mail email smtp imap pop ftp ns ns1 ns2 dns cdn static assets img images media files download " +
    "help support status blog news docs dev staging test beta demo preview sandbox m mobile " +
    "afia afiang afia-ng gaafia gafia gaafiang official team staff security abuse legal privacy terms billing pay payment payments checkout cart order orders " +
    "login logout signin signup register auth account accounts verify verification password " +
    "shop shops store stores market markets explore search map seller sellers buyer buyers vendor vendors " +
    "enugu ogbete paystack flutterwave opay moniepoint palmpay bank cbn efcc police govt"
  ).split(/\s+/)
);
// An old name stops opening the shop at once, but no other shop can take it for this long, so
// nobody can pick it up from old flyers and receipts to pose as the shop.
const RETIRE_DAYS = 180;
// How often an owner can change the username. Every change breaks the links they've shared.
const CHANGE_EVERY_DAYS = 30;
const DAY_MS = 86_400_000;
const NAME = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;

const subdomainSchema = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(NAME, "Use 3 to 30 letters, numbers or hyphens, starting and ending with a letter or number")
    .refine((n) => !n.includes("--"), "Don't use two hyphens together"),
});

const formatProblem = (name) => {
  const parsed = subdomainSchema.safeParse({ name });
  return parsed.success ? null : parsed.error.issues[0].message;
};

const usernameField = subdomainSchema.shape.name;

const retiredCutoff = () => new Date(Date.now() - RETIRE_DAYS * DAY_MS);
// When this shop may change its username next (null: now).
const changeableAt = (shop) => {
  if (!shop.subdomainChangedAt) return null;
  const at = new Date(shop.subdomainChangedAt.getTime() + CHANGE_EVERY_DAYS * DAY_MS);
  return at > new Date() ? at : null;
};
const enuguDate = (d) => d.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });

// Why a name can't be used by this shop, or null if it can.
const unavailableReason = async (db, name, shopId) => {
  const problem = formatProblem(name);
  if (problem) return problem;
  if (RESERVED.has(name) || looksLikeAfia(name)) return "That username is reserved";
  const owner = await db.shop.findUnique({ where: { subdomain: name }, select: { id: true } });
  if (owner && owner.id !== shopId) return "Another shop already uses that username";
  const retired = await db.retiredSubdomain.findUnique({ where: { name } });
  if (retired && retired.shopId !== shopId && retired.retiredAt > retiredCutoff()) return "That username was used by another shop recently";
  return null;
};

const checkSubdomain = async (shopId, userId, name) => {
  const { shop } = await getShopAccess(shopId, userId, "shop.edit");
  const clean = String(name ?? "").trim().toLowerCase();
  const reason = await unavailableReason(prisma, clean, shopId);
  const full = await prisma.shop.findUnique({ where: { id: shop.id }, select: { subdomainChangedAt: true } });
  return { name: clean, available: !reason, reason, changeableAt: changeableAt(full), changeEveryDays: CHANGE_EVERY_DAYS };
};

// Before a shop exists (the sign-up form). Limited, so it can't be used to list every name.
const checkNewName = async (userId, name) => {
  await limit(`username:check:${userId}`, 120, 3_600_000, "Too many checks. Try again in a little while.");
  const clean = String(name ?? "").trim().toLowerCase();
  const reason = await unavailableReason(prisma, clean, null);
  return { name: clean, available: !reason, reason };
};

const setSubdomain = async (shopId, user, { name }) => {
  const { shop: access } = await getShopAccess(shopId, user.id, "shop.edit");
  const shop = await prisma.shop.findUnique({ where: { id: access.id }, select: { subdomain: true } });
  if (shop.subdomain === name) return { subdomain: name };
  return prisma.$transaction(async (tx) => {
    // Re-read the change date under a row lock: two quick changes can't both pass the limit.
    const [{ subdomainChangedAt }] = await tx.$queryRaw`SELECT "subdomainChangedAt" FROM "Shop" WHERE id = ${shopId} FOR UPDATE`;
    const next = changeableAt({ subdomainChangedAt });
    if (next) throw new AppError(429, `You can change your username again on ${enuguDate(next)}.`, undefined, "USERNAME_CHANGE_LIMIT");
    // Serialise everyone touching these names, so a release and a claim can't cross.
    for (const n of [name, shop.subdomain].filter(Boolean).sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`subdomain:${n}`}))`;
    const reason = await unavailableReason(tx, name, shopId);
    if (reason) throw new AppError(409, reason);
    await tx.retiredSubdomain.deleteMany({ where: { name } });
    if (shop.subdomain) {
      await tx.retiredSubdomain.upsert({ where: { name: shop.subdomain }, create: { name: shop.subdomain, shopId }, update: { shopId, retiredAt: new Date() } });
    }
    try {
      await tx.shop.update({ where: { id: shopId }, data: { subdomain: name, subdomainChangedAt: new Date() } });
    } catch (err) {
      if (err.code === "P2002") throw new AppError(409, "Another shop already uses that username");
      throw err;
    }
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "shop.subdomain",
      entityType: "shop",
      entityId: shopId,
      summary: `Username changed from ${shop.subdomain} to ${name}. Links with the old name no longer open the shop.`,
    });
    return { subdomain: name };
  });
};

// A free username from the shop's name: the name itself, then -2 … -5, then a random ending.
// Always returns one (every shop must have a username).
const suggestFor = async (db, shopName) => {
  let base = slugify(shopName).replace(/-+/g, "-").slice(0, 24).replace(/^-|-$/g, "") || "shop";
  // A shop named like Afia itself would never find a free name from its own: start from "shop".
  if (looksLikeAfia(base)) base = "shop";
  for (const c of [base, ...[2, 3, 4, 5].map((n) => `${base}-${n}`)]) {
    if (!(await unavailableReason(db, c, null))) return c;
  }
  for (;;) {
    const c = `${base}-${crypto.randomBytes(3).toString("hex")}`;
    if (!(await unavailableReason(db, c, null))) return c;
  }
};

// Claim a username for a new shop inside the creating transaction. Chosen: must be free.
const claimForNewShop = async (tx, chosen, shopName) => {
  if (!chosen) return suggestFor(tx, shopName);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`subdomain:${chosen}`}))`;
  const reason = await unavailableReason(tx, chosen, null);
  if (reason) throw new AppError(409, reason, { username: reason }, "USERNAME_TAKEN");
  await tx.retiredSubdomain.deleteMany({ where: { name: chosen } });
  return chosen;
};

// Host → shop. Only the current username opens a shop; old ones don't (the owner was warned).
const resolveSubdomain = async (name) => {
  const clean = String(name ?? "").toLowerCase();
  if (formatProblem(clean)) return null;
  const shop = await prisma.shop.findUnique({ where: { subdomain: clean }, select: { slug: true, subdomain: true, status: true } });
  if (!shop || shop.status === "SUSPENDED") return null;
  return { slug: shop.slug, subdomain: shop.subdomain };
};

module.exports = {
  RESERVED,
  CHANGE_EVERY_DAYS,
  subdomainSchema,
  usernameField,
  checkSubdomain,
  checkNewName,
  setSubdomain,
  suggestFor,
  claimForNewShop,
  resolveSubdomain,
};
