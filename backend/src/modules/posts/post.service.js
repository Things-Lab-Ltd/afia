const crypto = require("crypto");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { naira } = require("../../utils/money");
const { appUrl, storeLink } = require("../../utils/appUrl");
const { watDate, watDateStart, WAT_OFFSET_MS, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");
const { logActivity } = require("../activity/activity.service");
const { notify, shopRecipients } = require("../notifications/notification.service");

// Daily Post (item 40). WhatsApp has no official way to post a Status for you (and unofficial tools
// get numbers banned), so at the seller's chosen time Afia gets the post ready (product, picture,
// caption, tracked link) and reminds them; they share it in two taps.

const PERM = "promo.manage";
// A late server still makes the day's post, but not more than this long after the planned time.
const LATE_MS = 6 * 60 * 60 * 1000;
const MAX_A_DAY = 50;

const TEMPLATES = [
  "{name}, {price}. Available now at {shop}! Order here: {link}",
  "Fresh in stock: {name} for {price} 🔥 Tap to order: {link}",
  "Today's pick at {shop}: {name}, only {price}. Order on WhatsApp or here: {link}",
  "Don't miss {name} ({price}). Limited stock! {link}",
];

const watNow = (now) => {
  const local = new Date(now.getTime() + WAT_OFFSET_MS);
  return { minute: local.getUTCHours() * 60 + local.getUTCMinutes(), weekday: (local.getUTCDay() + 6) % 7, day: watDate(now) };
};

const fill = (template, values) => template.replace(/\{(name|price|link|shop)\}/g, (_, k) => values[k] ?? "");

const priceText = (p) => (p.priceMode === "CALL_FOR_PRICE" || p.priceKobo == null ? "call for price" : naira(p.priceKobo));

// The link in a caption: short, so it isn't cut off on a status. It opens postTarget.
const postLink = (code) => appUrl(`/d/${code}`);
// Where that leads: the product (or the store), tagged so visits and orders are counted for the post.
const postTarget = (shop, product, code) => {
  const base = product ? appUrl(`/p/${product.id}`) : storeLink(shop);
  return `${base}${base.includes("?") ? "&" : "?"}dp=${code}`;
};

// Letters and digits only: chat apps leave a "-" or "_" at the end out of a link.
const CODE_CHARS = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 8 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join("");

const captionFor = (template, { shop, product, code }) =>
  fill(template, { name: product?.name ?? shop.name, price: product ? priceText(product) : "", shop: shop.name, link: postLink(code) }).slice(0, 1000);

const pickSelect = { id: true, name: true, priceKobo: true, priceMode: true };

// Next product to post. FIXED: the seller's list in turn. ROTATE: any product on sale and in stock,
// least recently posted first. Sold-out or hidden products are skipped either way.
const pickProduct = async (db, shopId, plan) => {
  const live = { shopId, isActive: true, quantity: { gt: 0 } };
  if (plan.mode === "FIXED") {
    if (!plan.productIds.length) return null;
    const ok = new Set((await db.product.findMany({ where: { ...live, id: { in: plan.productIds } }, select: { id: true } })).map((p) => p.id));
    if (!ok.size) return null;
    const last = await db.dailyPost.findFirst({ where: { shopId, productId: { in: plan.productIds } }, orderBy: [{ day: "desc" }, { createdAt: "desc" }], select: { productId: true } });
    const start = last ? plan.productIds.indexOf(last.productId) + 1 : 0;
    for (let i = 0; i < plan.productIds.length; i++) {
      const id = plan.productIds[(start + i) % plan.productIds.length];
      if (ok.has(id)) return id;
    }
    return null;
  }
  const [row] = await db.$queryRaw`
    SELECT p.id FROM "Product" p
    LEFT JOIN LATERAL (SELECT max(d."day") AS last FROM "DailyPost" d WHERE d."productId" = p.id) d ON true
    WHERE p."shopId" = ${shopId} AND p."isActive" AND p.quantity > 0
    ORDER BY d.last ASC NULLS FIRST, (SELECT count(*) FROM "ProductImage" i WHERE i."productId" = p.id) > 0 DESC, random()
    LIMIT 1`;
  return row?.id ?? null;
};

const createPost = async (shopId, { day, productId, plan, accent = plan.accent ?? null, auto }) => {
  const shop = await prisma.shop.findUnique({ where: { id: shopId }, select: { name: true, status: true } });
  if (!shop || shop.status === "SUSPENDED") return null;
  const product = productId ? await prisma.product.findUnique({ where: { id: productId }, select: pickSelect }) : null;
  const code = newCode();
  return prisma.dailyPost.create({
    data: { shopId, day: new Date(`${day}T00:00:00Z`), productId, code, accent, auto, caption: captionFor(plan.captionTemplate, { shop, product, code }) },
  });
};

// Makes the day's planned post once (the (shop, day) key for planned posts decides if two servers
// race). Returns it or null.
const makePlanned = async (shopId, day, plan) => {
  try {
    return await createPost(shopId, { day, plan, auto: true, productId: await pickProduct(prisma, shopId, plan) });
  } catch (err) {
    if (err.code === "P2002") return null;
    throw err;
  }
};

const defaultPlan = { active: false, mode: "ROTATE", productIds: [], minuteOfDay: 960, days: [0, 1, 2, 3, 4, 5, 6], captionTemplate: TEMPLATES[0], accent: null };

const getPlan = async (shopId, userId) => {
  const { shop } = await getShopAccess(shopId, userId, PERM);
  return { plan: { shopId, ...(await planOf(shopId)) }, templates: TEMPLATES, storeAccent: shop.design?.accent ?? "green" };
};

const savePlan = async (shopId, user, input) => {
  await getShopAccess(shopId, user.id, PERM);
  if (input.productIds?.length) {
    const found = await prisma.product.count({ where: { shopId, id: { in: input.productIds } } });
    if (found !== new Set(input.productIds).size) throw new AppError(400, "Some of those products aren't in this shop");
  }
  if (input.mode === "FIXED" && !input.productIds?.length) throw new AppError(400, "Choose the products to post");
  const data = { ...input, productIds: [...new Set(input.productIds ?? [])], days: [...new Set(input.days)].sort() };
  const plan = await prisma.postPlan.upsert({ where: { shopId }, create: { shopId, ...data, createdById: user.id }, update: data });
  const hh = String(Math.floor(plan.minuteOfDay / 60)).padStart(2, "0");
  const mm = String(plan.minuteOfDay % 60).padStart(2, "0");
  await logActivity(null, { shopId, actor: user, action: "post.plan", entityType: "shop", entityId: shopId, summary: plan.active ? `Daily Post on at ${hh}:${mm} (${plan.mode === "ROTATE" ? "rotating products" : `${plan.productIds.length} chosen products`})` : "Daily Post turned off" });
  return plan;
};

const planOf = async (shopId) => (await prisma.postPlan.findUnique({ where: { shopId } })) ?? defaultPlan;

// A random product in stock that isn't already in one of today's posts (or `not`, the one being
// swapped), if there is one.
const surprise = async (shopId, not = null) => {
  const [row] = await prisma.$queryRaw`
    SELECT p.id FROM "Product" p
    WHERE p."shopId" = ${shopId} AND p."isActive" AND p.quantity > 0 AND p.id IS DISTINCT FROM ${not}
    ORDER BY EXISTS (SELECT 1 FROM "DailyPost" d WHERE d."productId" = p.id AND d."day" = ${watDate()}::date AND d."deletedAt" IS NULL),
      EXISTS (SELECT 1 FROM "ProductImage" i WHERE i."productId" = p.id) DESC, random()
    LIMIT 1`;
  return row?.id ?? null;
};

// The product the seller tapped, checked to be theirs and on sale.
const chosen = async (shopId, productId) => {
  const product = await prisma.product.findFirst({ where: { id: productId, shopId, isActive: true }, select: { id: true } });
  if (!product) throw new AppError(404, "Product not found");
  return product.id;
};

// Another post for today, as many as the seller likes (the cap only stops a runaway script).
const addPost = async (shopId, user, { productId, accent }) => {
  await getShopAccess(shopId, user.id, PERM);
  const day = watDate();
  if ((await prisma.dailyPost.count({ where: { shopId, day: new Date(`${day}T00:00:00Z`) } })) >= MAX_A_DAY) throw new AppError(429, "That's a lot of posts for one day. Try again tomorrow.");
  const plan = await planOf(shopId);
  const post = await createPost(shopId, { day, plan, auto: false, productId: productId ? await chosen(shopId, productId) : await surprise(shopId), ...(accent && { accent }) });
  if (!post) throw new AppError(403, "This shop can't make posts right now");
  return getPost(shopId, user.id, post.id);
};

// Today's newest post, made now if there isn't one (older copies of the app ask for this).
const postToday = async (shopId, user) => {
  await getShopAccess(shopId, user.id, PERM);
  const post = await prisma.dailyPost.findFirst({ where: { shopId, day: new Date(`${watDate()}T00:00:00Z`), deletedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true } });
  return post ? getPost(shopId, user.id, post.id) : addPost(shopId, user, {});
};

// Another product for a post: the one the seller tapped, or a surprise. The caption is written again.
const changeProduct = async (shopId, postId, user, { productId }) => {
  await getShopAccess(shopId, user.id, PERM);
  const post = await prisma.dailyPost.findFirst({ where: { id: postId, shopId, deletedAt: null }, include: { shop: { select: { name: true } } } });
  if (!post) throw new AppError(404, "Post not found");
  const id = productId ? await chosen(shopId, productId) : await surprise(shopId, post.productId);
  if (!id) throw new AppError(400, "No other product in stock to post");
  const product = await prisma.product.findUnique({ where: { id }, select: pickSelect });
  const { captionTemplate } = await planOf(shopId);
  await prisma.dailyPost.update({ where: { id: post.id }, data: { productId: id, caption: captionFor(captionTemplate, { shop: post.shop, product, code: post.code }) } });
  return getPost(shopId, user.id, post.id);
};

// Caption and colour. keepAccent: the colour is for the next posts too (false: back to the store's).
const updatePost = async (shopId, postId, user, { caption, accent, keepAccent }) => {
  await getShopAccess(shopId, user.id, PERM);
  const { count } = await prisma.dailyPost.updateMany({ where: { id: postId, shopId, deletedAt: null }, data: { ...(caption && { caption }), ...(accent && { accent }) } });
  if (!count) throw new AppError(404, "Post not found");
  if (accent && keepAccent) {
    // Someone who never set a schedule gets one that's switched off, just to remember the colour.
    await prisma.postPlan.upsert({ where: { shopId }, create: { shopId, ...defaultPlan, accent, createdById: user.id }, update: { accent } });
  } else if (keepAccent === false) {
    await prisma.postPlan.updateMany({ where: { shopId }, data: { accent: null } });
  }
  return getPost(shopId, user.id, postId);
};

const removePost = async (shopId, postId, user) => {
  await getShopAccess(shopId, user.id, PERM);
  const { count } = await prisma.dailyPost.updateMany({ where: { id: postId, shopId, deletedAt: null }, data: { deletedAt: new Date() } });
  if (!count) throw new AppError(404, "Post not found");
};

const markShared = async (shopId, postId, user) => {
  await getShopAccess(shopId, user.id, PERM);
  const { count } = await prisma.dailyPost.updateMany({ where: { id: postId, shopId, sharedAt: null }, data: { sharedAt: new Date() } });
  if (!count && !(await prisma.dailyPost.findFirst({ where: { id: postId, shopId }, select: { id: true } }))) throw new AppError(404, "Post not found");
  return { ok: true };
};

// Visits (from the tagged link) and orders that came from each post.
const results = async (shopId, posts) => {
  if (!posts.length) return new Map();
  const [visits, orders] = await Promise.all([
    prisma.shopStat.groupBy({ by: ["key"], where: { shopId, kind: "POST_VISIT", key: { in: posts.map((p) => p.code) } }, _sum: { count: true } }),
    prisma.invoice.groupBy({ by: ["dailyPostId"], where: { shopId, dailyPostId: { in: posts.map((p) => p.id) }, status: { not: "CANCELLED" }, NOT: { payOnline: true, paidKobo: 0 } }, _count: true }),
  ]);
  const v = new Map(visits.map((r) => [r.key, r._sum.count ?? 0]));
  const o = new Map(orders.map((r) => [r.dailyPostId, r._count]));
  return new Map(posts.map((p) => [p.id, { visits: v.get(p.code) ?? 0, orders: o.get(p.id) ?? 0 }]));
};

// What the picture shows. The colour: the post's own, or else the store's.
const picture = (p, shop) => ({
  shop: {
    name: shop.name,
    logoUrl: shop.logoUrl,
    accent: p.accent ?? shop.design?.accent ?? null,
    link: storeLink(shop).replace(/^https?:\/\//, "").replace(/\/$/, ""),
  },
  product: p.product && { name: p.product.name, price: priceText(p.product), image: p.product.images[0]?.url ?? null },
});

const postView = (p, shop, r) => {
  const pic = picture(p, shop);
  // Changes with the picture, so a copy made before an edit is never shown or shared.
  const version = crypto.createHash("sha1").update(JSON.stringify(pic)).digest("hex").slice(0, 10);
  return {
    id: p.id,
    day: p.day.toISOString().slice(0, 10),
    code: p.code,
    caption: p.caption,
    auto: p.auto,
    sharedAt: p.sharedAt,
    createdAt: p.createdAt,
    link: postLink(p.code),
    imageUrl: appUrl(`/post-image/${p.code}?v=${version}`),
    picture: pic,
    product: p.product ? { id: p.product.id, name: p.product.name, priceKobo: p.product.priceKobo, image: p.product.images?.[0]?.url ?? null } : null,
    visits: r?.visits ?? 0,
    orders: r?.orders ?? 0,
  };
};

const productSelect = { select: { ...pickSelect, images: { orderBy: { position: "asc" }, take: 1, select: { url: true } } } };
const shopSelect = { select: { name: true, slug: true, subdomain: true, logoUrl: true, design: true, status: true } };

const getPost = async (shopId, userId, postId) => {
  await getShopAccess(shopId, userId, PERM);
  const post = await prisma.dailyPost.findFirst({ where: { id: postId, shopId, deletedAt: null }, include: { product: productSelect, shop: shopSelect } });
  if (!post) throw new AppError(404, "Post not found");
  const plan = await planOf(shopId);
  return { ...postView(post, post.shop, (await results(shopId, [post])).get(post.id)), keepAccent: Boolean(post.accent) && plan.accent === post.accent };
};

// Days in a row (up to today or yesterday) with a shared post.
const streakOf = (sharedDays, today) => {
  const set = new Set(sharedDays);
  let d = set.has(today) ? today : watDate(new Date(watDateStart(today).getTime() - DAY_MS / 2));
  let n = 0;
  while (set.has(d)) {
    n += 1;
    d = watDate(new Date(watDateStart(d).getTime() - DAY_MS / 2));
  }
  return n;
};

const history = async (shopId, userId) => {
  const { shop } = await getShopAccess(shopId, userId, PERM);
  const posts = await prisma.dailyPost.findMany({ where: { shopId, deletedAt: null }, orderBy: [{ day: "desc" }, { createdAt: "desc" }], take: 100, include: { product: productSelect } });
  const r = await results(shopId, posts);
  const shared = await prisma.dailyPost.findMany({ where: { shopId, sharedAt: { not: null }, day: { gte: new Date(Date.now() - 400 * DAY_MS) } }, select: { day: true } });
  return {
    posts: posts.map((p) => postView(p, shop, r.get(p.id))),
    streak: streakOf(shared.map((s) => s.day.toISOString().slice(0, 10)), watDate()),
  };
};

// Public: what the picture shows (all of it is on the store anyway), and where the short link leads.
// A removed post still answers: people may have its link on a status or in a chat.
const publicPost = async (code) => {
  const post = await prisma.dailyPost.findUnique({ where: { code: String(code) }, include: { product: productSelect, shop: shopSelect } });
  if (!post || post.shop.status === "SUSPENDED") throw new AppError(404, "Not found");
  return { ...picture(post, post.shop), target: postTarget(post.shop, post.product, post.code) };
};

// Worker, every minute: make the posts that are due and remind the seller.
const runPosts = async (now = new Date()) => {
  const { minute, weekday, day } = watNow(now);
  const earliest = Math.max(0, minute - LATE_MS / 60_000);
  const due = await prisma.$queryRaw`
    SELECT p."shopId", p.mode::text AS mode, p."productIds", p."captionTemplate", p."minuteOfDay", p.accent
    FROM "PostPlan" p JOIN "Shop" s ON s.id = p."shopId" AND s.status <> 'SUSPENDED'
    WHERE p.active AND p."minuteOfDay" BETWEEN ${earliest} AND ${minute} AND ${weekday} = ANY(p.days)
      AND NOT EXISTS (SELECT 1 FROM "DailyPost" d WHERE d."shopId" = p."shopId" AND d."day" = ${day}::date AND d.auto)
    LIMIT 200`;
  for (const plan of due) {
    const post = await makePlanned(plan.shopId, day, plan).catch((err) => console.error("daily post:", err.message));
    if (!post) continue;
    await notify(prisma, {
      userIds: await shopRecipients(prisma, plan.shopId, PERM),
      shopId: plan.shopId,
      type: "post.ready",
      title: "Your status post is ready",
      body: "Tap, then share to your WhatsApp Status. It takes two taps.",
      url: `/dashboard/post/${post.id}`,
      data: { postId: post.id },
    });
  }
  return due.length;
};

// The order came from a post's link (the browser remembers the code for a few days).
const postIdForOrder = async (shopId, code) => {
  if (!code) return null;
  const post = await prisma.dailyPost.findUnique({ where: { code: String(code) }, select: { id: true, shopId: true, day: true } });
  return post && post.shopId === shopId && post.day > new Date(Date.now() - 8 * DAY_MS) ? post.id : null;
};

module.exports = { TEMPLATES, fill, streakOf, getPlan, savePlan, addPost, postToday, changeProduct, updatePost, removePost, markShared, getPost, history, publicPost, runPosts, postIdForOrder, watNow };
