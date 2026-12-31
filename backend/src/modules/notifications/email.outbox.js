const prisma = require("../../config/prismaClient");
const { mailAvailable, sendMail } = require("../auth/mail.service");
const { appUrl } = require("../../utils/appUrl");
const { renderEmail } = require("../../services/emailTemplate");

// Important notifications also go by email: anything about the shop's standing, money, new orders
// and disputes. Everyday alerts (each sale, stock counts, questions) stay in the app and on the phone.
// Only to a confirmed email: someone without one is skipped quietly, never an error, so another
// channel (SMS, once a sender ID is approved) can be added beside this without changing callers.
const EMAILED = new Set([
  // The shop itself (Afia's decisions).
  "shop.verified",
  "shop.rejected",
  "shop.suspended",
  "shop.unsuspended",
  "shop.kyc",
  "shop.account",
  // Orders and money.
  "order.placed",
  "order.payment",
  "order.overdue",
  "order.dispute",
  // Buyers.
  "dispute.update",
  // Rewards.
  "referral.qualified",
  "agent.commission",
  // Afia team.
  "admin.kyc",
  "admin.report",
  "admin.dispute",
]);

const wantsEmail = (type) => EMAILED.has(type) && mailAvailable();

const MAX_ATTEMPTS = 3;
const BATCH = 25;

// Set when this server creates an emailed notification, so the reply to that request sends it
// (hosting may stop a server soon after it answers, so mail isn't left for later).
let pending = false;
const markPending = () => {
  pending = true;
};

// Claims a batch with a 2-minute lease, like the push worker: several servers never send one twice.
const claimBatch = () => prisma.$queryRaw`
  UPDATE "Notification"
  SET "emailAttempts" = "emailAttempts" + 1, "emailNextAt" = now() + interval '2 minutes'
  WHERE id IN (
    SELECT id FROM "Notification"
    WHERE "emailState" = 'PENDING'
      AND ("emailNextAt" IS NULL OR "emailNextAt" <= now())
      AND "createdAt" > now() - interval '1 day'
    ORDER BY "createdAt"
    LIMIT ${BATCH}
    FOR UPDATE SKIP LOCKED
  )
  RETURNING id, "userId", "shopId", type, title, body, url, "emailAttempts"`;

// A shop's alert opens in that shop (an owner of several branches would otherwise land on another).
const link = (url, shopId) => {
  const path = url && url.startsWith("/") && !url.startsWith("//") ? url : "/dashboard";
  const withShop = shopId && path.startsWith("/dashboard") ? `${path}${path.includes("?") ? "&" : "?"}shop=${encodeURIComponent(shopId)}` : path;
  return appUrl(withShop);
};

const TAGS = { shop: "Your shop", order: "Orders", dispute: "Your order", referral: "Rewards", agent: "Rewards", admin: "Afia team" };

const render = (n, user, shopName) => {
  const url = link(n.url, n.shopId);
  const hello = user.name ? `Hi ${user.name.split(" ")[0]},` : "Hi,";
  const where = shopName ? ` (${shopName})` : "";
  const alert = /suspended|rejected|overdue|dispute/.test(n.type) || n.title.startsWith("We couldn't");
  return {
    to: user.email,
    subject: `${n.title}${where && !n.title.includes(shopName) ? where : ""}`.slice(0, 150),
    ...renderEmail({
      preheader: n.body,
      tag: TAGS[n.type.split(".")[0]] ?? "Afia",
      tone: alert ? "alert" : "brand",
      heading: n.title,
      paragraphs: [hello, n.body],
      button: { label: "Open Afia", url },
      reason: "You got this email because it's an important update about your Afia account. Everyday alerts stay in the app.",
      text: `${hello}\n\n${n.title}\n${n.body}\n\n${url}`,
    }),
  };
};

const settle = (id, data) => prisma.notification.update({ where: { id }, data: { emailNextAt: null, ...data } });

// Sends one batch. Returns how many it handled, so callers can loop while busy.
const drainOnce = async () => {
  if (!mailAvailable()) return 0;
  const batch = await claimBatch();
  if (!batch.length) return 0;
  const [users, shops] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(batch.map((n) => n.userId))] } }, select: { id: true, name: true, email: true, emailVerifiedAt: true } }),
    prisma.shop.findMany({ where: { id: { in: [...new Set(batch.map((n) => n.shopId).filter(Boolean))] } }, select: { id: true, name: true } }),
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const shopName = new Map(shops.map((s) => [s.id, s.name]));
  for (const n of batch) {
    const user = userById.get(n.userId);
    // No confirmed email: nothing to send (the in-app notification still stands).
    if (!user?.email || !user.emailVerifiedAt) {
      await settle(n.id, { emailState: "NONE" });
      continue;
    }
    try {
      await sendMail(render(n, user, n.shopId ? shopName.get(n.shopId) : null));
      await settle(n.id, { emailState: "SENT" });
    } catch (err) {
      console.error(`[mail] notification ${n.id}:`, err.message);
      if (n.emailAttempts >= MAX_ATTEMPTS) await settle(n.id, { emailState: "FAILED" });
      else await prisma.notification.update({ where: { id: n.id }, data: { emailNextAt: new Date(Date.now() + 60_000 * n.emailAttempts) } });
    }
  }
  return batch.length;
};

// Sends what's waiting, for at most `budgetMs`. Never throws: mail must not break the request.
let draining = null;
const flush = (budgetMs = 8000) => {
  // Already sending: go again afterwards if more arrived meanwhile.
  if (draining) return draining.then(() => (pending ? flush(budgetMs) : undefined));
  pending = false;
  const until = Date.now() + budgetMs;
  draining = (async () => {
    try {
      while (Date.now() < until && (await drainOnce()) > 0);
    } catch (err) {
      console.error("[mail] notification emails:", err.message);
    } finally {
      draining = null;
    }
  })();
  return draining;
};

// Express middleware: a reply waits for the emails its request created before going out.
const flushBeforeReply = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (!pending) return json(body);
    flush().finally(() => json(body));
    return res;
  };
  // Replies without a body (204s): send afterwards.
  res.on("finish", () => {
    if (pending) flush();
  });
  next();
};

module.exports = { EMAILED, wantsEmail, markPending, drainOnce, flush, flushBeforeReply };
