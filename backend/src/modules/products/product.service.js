const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { withFlash } = require("../promotions/flash");
const { UPLOADS } = require("../../config/constants");
const { naira } = require("../../utils/money");
const crypto = require("crypto");
const { saveImages, deleteImage, deleteImages } = require("../../services/storage.service");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { logActivity } = require("../activity/activity.service");
const { serializeForRole, publicProductSelect, serializePublicProduct } = require("./product.serialize");
const { withLiveStatus } = require("../shops/shop.service");

const withImages = {
  images: { orderBy: { position: "asc" } },
  category: { select: { id: true, name: true, slug: true } },
  collections: { orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, name: true } },
  variants: { orderBy: { position: "asc" } },
};
const { assertCollections } = require("./collection.service");
// Prisma's form for "this product is in exactly these categories".
const inCollections = (ids, how) => (ids === undefined ? {} : { collections: { [how]: [...new Set(ids)].map((id) => ({ id })) } });

const findProductInShop = async (db, shopId, productId) => {
  const product = await db.product.findUnique({ where: { id: productId }, include: withImages });
  if (!product || product.shopId !== shopId) throw new AppError(404, "Product not found");
  return product;
};

// Returns { product, role } after checking the caller may use this permission in the shop.
const loadProduct = async (shopId, productId, userId, permission = "product.view") => {
  const { role } = await getShopAccess(shopId, userId, permission);
  return { product: await findProductInShop(prisma, shopId, productId), role };
};

const getOwnedProduct = async (shopId, productId, userId) => {
  const { product, role } = await loadProduct(shopId, productId, userId);
  return serializeForRole(product, role);
};

const listProducts = async (shopId, userId) => {
  const { role } = await getShopAccess(shopId, userId, "product.view");
  const products = await prisma.product.findMany({ where: { shopId }, orderBy: { createdAt: "desc" }, include: withImages });
  return products.map((p) => serializeForRole(p, role));
};

// Works out the final price fields so a SHOWN product always has a price.
const resolvePrice = (current, data) => {
  const priceMode = data.priceMode ?? current.priceMode;
  if (priceMode === "CALL_FOR_PRICE") return { priceMode, priceKobo: null };
  const priceKobo = data.priceKobo !== undefined ? data.priceKobo : current.priceKobo;
  if (priceKobo == null) throw new AppError(400, "Enter a price, or choose \"Call for price\"");
  return { priceMode, priceKobo };
};

const assertTiersBelow = (tiers, priceKobo) => {
  if (!tiers || priceKobo == null) return;
  if (tiers.some((t) => t.priceKobo >= Number(priceKobo))) {
    throw new AppError(400, "Bulk prices must be lower than the normal price");
  }
};

const activeStock = (variants) => variants.filter((v) => v.isActive).reduce((sum, v) => sum + v.quantity, 0);

// Brings a product's total stock in line with its active variants.
const syncProductQuantity = async (tx, productId) => {
  const variants = await tx.productVariant.findMany({ where: { productId }, select: { quantity: true, isActive: true } });
  if (!variants.length) return;
  await tx.product.update({ where: { id: productId }, data: { quantity: activeStock(variants) } });
};

// New variants get defaults. Existing ones only change the fields that were sent, so a form that
// doesn't show (say) minimum price or barcode can't wipe them.
const OPTIONAL_VARIANT_FIELDS = ["priceKobo", "costKobo", "minPriceKobo", "barcode"];
const variantData = (v, position, { existing = false } = {}) => {
  const data = { name: v.name, attributes: v.attributes ?? null, isActive: v.isActive ?? true, position };
  for (const field of OPTIONAL_VARIANT_FIELDS) {
    if (v[field] !== undefined) data[field] = v[field];
    else if (!existing) data[field] = null;
  }
  return data;
};

// Rebuilds this product's entries in the shop's barcode index from what was just saved.
const syncBarcodes = async (tx, shopId, productId) => {
  const product = await tx.product.findUnique({
    where: { id: productId },
    select: { barcode: true, variants: { where: { isActive: true }, select: { id: true, name: true, barcode: true } } },
  });
  const rows = [
    ...(product.barcode ? [{ shopId, code: product.barcode, productId, variantId: null }] : []),
    ...product.variants.filter((v) => v.barcode).map((v) => ({ shopId, code: v.barcode, productId, variantId: v.id })),
  ];
  const codes = rows.map((r) => r.code);
  if (new Set(codes).size !== codes.length) throw new AppError(400, "Each barcode can only be used once");
  await tx.shopBarcode.deleteMany({ where: { productId } });
  if (!rows.length) return;
  const taken = await tx.shopBarcode.findFirst({ where: { shopId, code: { in: codes } }, include: { product: { select: { name: true } } } });
  if (taken) throw new AppError(409, `Barcode ${taken.code} is already on ${taken.product.name}`);
  try {
    await tx.shopBarcode.createMany({ data: rows });
  } catch (err) {
    if (err.code === "P2002") throw new AppError(409, "That barcode was just added to another product");
    throw err;
  }
};

// Roles that can't see cost or minimum prices can't set them either.
const assertCanSetHidden = (role, data) => {
  if (can(role, "product.cost")) return;
  const touches = (d) => d.costKobo !== undefined || d.minPriceKobo !== undefined;
  if (touches(data) || (data.variants ?? []).some(touches)) {
    throw new AppError(403, "Only the owner or a manager can set cost and minimum prices");
  }
};

// A category that doesn't exist (an old app, or a removed category) gets a plain answer, not a database error.
const assertCategory = async (categoryId) => {
  if (categoryId && !(await prisma.category.findUnique({ where: { id: categoryId }, select: { id: true } }))) {
    throw new AppError(400, "That category isn't available any more. Choose another one.");
  }
};

const tooManyPhotos = (room) =>
  new AppError(400, `A product can have ${UPLOADS.maxImagesPerProduct} photos. You can add ${Math.max(room, 0)} more.`);

// The product and its photos are saved together or not at all: photos are uploaded first, then the
// product and its photo records go in one transaction. If anything fails, the uploaded photos are
// deleted again and nothing is saved, so trying again never makes a second copy of the product.
const createProduct = async (shopId, user, data, files = []) => {
  const { role } = await getShopAccess(shopId, user.id, "product.edit");
  assertCanSetHidden(role, data);
  if (files.length > UPLOADS.maxImagesPerProduct) throw tooManyPhotos(UPLOADS.maxImagesPerProduct);
  await assertCategory(data.categoryId);
  await assertCollections(shopId, data.collectionIds);
  const { variants = [], collectionIds, ...fields } = data;
  const id = crypto.randomUUID();
  const photos = await saveImages(files.map((f) => f.buffer), `products/${id}`);
  try {
    return await saveNewProduct(shopId, user, role, id, { ...fields, ...inCollections(collectionIds, "connect") }, variants, photos);
  } catch (err) {
    await deleteImages(photos);
    throw err;
  }
};

const saveNewProduct = async (shopId, user, role, id, fields, variants, photos) => {
  const product = await prisma.$transaction(async (tx) => {
    const created = await tx.product.create({
      data: {
        ...fields,
        id,
        shopId,
        variantOptions: variants.length ? fields.variantOptions ?? null : null,
        quantity: variants.length ? activeStock(variants.map((v) => ({ ...v, quantity: v.quantity ?? 0 }))) : fields.quantity,
      },
    });
    if (variants.length) {
      await tx.productVariant.createMany({
        data: variants.map((v, i) => ({ ...variantData(v, i), productId: created.id, quantity: v.quantity ?? 0 })),
      });
    }
    if (photos.length) {
      await tx.productImage.createMany({
        data: photos.map((p, i) => ({ productId: created.id, url: p.url, publicId: p.publicId, position: i })),
      });
    }
    await syncBarcodes(tx, shopId, created.id);
    await logActivity(tx, {
      shopId,
      actor: user,
      action: "product.created",
      entityType: "product",
      entityId: created.id,
      summary: `Added ${created.name}${variants.length ? ` (${variants.length} variants)` : ""} at ${naira(created.priceKobo)}`,
    });
    return findProductInShop(tx, shopId, created.id);
  });
  return serializeForRole(product, role);
};

// Replaces the variant list. Variants that were sold before are hidden instead of deleted, so old receipts keep them.
const syncVariants = async (tx, product, variants) => {
  const existing = new Map(product.variants.map((v) => [v.id, v]));
  const keep = new Set();
  for (const [i, v] of variants.entries()) {
    if (v.id) {
      if (!existing.has(v.id)) throw new AppError(400, "One of the variants isn't part of this product");
      keep.add(v.id);
      await tx.productVariant.update({ where: { id: v.id }, data: variantData(v, i, { existing: true }) });
    } else {
      await tx.productVariant.create({ data: { ...variantData(v, i), productId: product.id, quantity: v.quantity ?? 0 } });
    }
  }
  for (const old of product.variants) {
    if (keep.has(old.id)) continue;
    const sold = await tx.invoiceItem.count({ where: { variantId: old.id } });
    if (sold) await tx.productVariant.update({ where: { id: old.id }, data: { isActive: false } });
    else await tx.productVariant.delete({ where: { id: old.id } });
  }
};

const describeChanges = (before, data, price) => {
  const notes = [];
  if (price.priceKobo !== undefined && Number(before.priceKobo ?? 0) !== Number(price.priceKobo ?? 0)) {
    notes.push(`price ${naira(before.priceKobo)} → ${naira(price.priceKobo)}`);
  }
  if (price.priceMode && price.priceMode !== before.priceMode) notes.push(price.priceMode === "CALL_FOR_PRICE" ? "now call for price" : "price shown");
  if (data.costKobo !== undefined && Number(before.costKobo ?? 0) !== Number(data.costKobo ?? 0)) notes.push("cost price changed");
  if (data.minPriceKobo !== undefined && Number(before.minPriceKobo ?? 0) !== Number(data.minPriceKobo ?? 0)) {
    notes.push("minimum price changed");
  }
  if (data.quantity !== undefined && data.quantity !== before.quantity) notes.push(`stock ${before.quantity} → ${data.quantity}`);
  if (data.name && data.name !== before.name) notes.push(`renamed from "${before.name}"`);
  if (data.isActive !== undefined && data.isActive !== before.isActive) notes.push(data.isActive ? "shown to buyers" : "hidden from buyers");
  if (data.priceTiers !== undefined) notes.push("bulk prices updated");
  if (data.variants !== undefined) notes.push("variants updated");
  if (data.collectionIds !== undefined) {
    const was = before.collections.map((c) => c.id).sort().join();
    if ([...new Set(data.collectionIds)].sort().join() !== was) notes.push("categories changed");
  }
  return notes;
};

const updateProduct = async (shopId, productId, user, data) => {
  const { product, role } = await loadProduct(shopId, productId, user.id, "product.edit");
  assertCanSetHidden(role, data);
  await assertCategory(data.categoryId);
  await assertCollections(shopId, data.collectionIds);
  const { variants, collectionIds, ...fields } = data;

  const touchesPrice = fields.priceMode !== undefined || fields.priceKobo !== undefined;
  const price = touchesPrice ? resolvePrice(product, fields) : {};
  const finalPrice = price.priceKobo !== undefined ? price.priceKobo : product.priceKobo;
  const finalTiers = fields.priceTiers !== undefined ? fields.priceTiers : product.priceTiers;
  if (price.priceMode === "CALL_FOR_PRICE") fields.priceTiers = null;
  else assertTiersBelow(finalTiers, finalPrice);

  const willHaveVariants = variants !== undefined ? variants.length > 0 : product.variants.length > 0;
  if (fields.quantity !== undefined && willHaveVariants) {
    throw new AppError(400, "This product has variants. Change stock on each variant instead.");
  }
  if (fields.quantity !== undefined && role !== "OWNER") {
    throw new AppError(403, "Use \"New stock arrived\" or a stock adjustment so the change is recorded");
  }

  const notes = describeChanges(product, data, price);
  const updated = await prisma.$transaction(async (tx) => {
    if (variants !== undefined) {
      await syncVariants(tx, product, variants);
      if (!variants.length) fields.variantOptions = null;
      // A product that loses all its variants keeps the stock they had.
      if (!variants.length && product.variants.length) fields.quantity = activeStock(product.variants);
    }
    await tx.product.update({ where: { id: productId }, data: { ...fields, ...price, ...inCollections(collectionIds, "set") } });
    // Every stock change leaves a record, including an owner typing a new quantity.
    if (fields.quantity !== undefined && fields.quantity !== product.quantity && !product.variants.length) {
      await tx.stockMovement.create({
        data: { productId, change: fields.quantity - product.quantity, reason: "ADJUSTMENT", note: "Quantity edited", createdById: user.id },
      });
    }
    if (variants?.length) await syncProductQuantity(tx, productId);
    if (fields.barcode !== undefined || variants !== undefined) await syncBarcodes(tx, shopId, productId);
    if (notes.length) {
      await logActivity(tx, {
        shopId,
        actor: user,
        action: "product.updated",
        entityType: "product",
        entityId: productId,
        summary: `Edited ${fields.name ?? product.name}: ${notes.join(", ")}`,
      });
    }
    return findProductInShop(tx, shopId, productId);
  });
  return serializeForRole(updated, role);
};

// What a scanned code is: the product, and which option if the code is on one.
const findByBarcode = async (shopId, userId, code) => {
  const { role } = await getShopAccess(shopId, userId, "product.view");
  const hit = await prisma.shopBarcode.findUnique({ where: { shopId_code: { shopId, code: String(code).trim() } } });
  if (!hit) throw new AppError(404, "No product has that barcode yet");
  const product = await findProductInShop(prisma, shopId, hit.productId);
  return { product: serializeForRole(product, role), variantId: hit.variantId };
};

const deleteProduct = async (shopId, productId, user) => {
  const { product } = await loadProduct(shopId, productId, user.id, "product.edit");
  await prisma.product.delete({ where: { id: productId } });
  await logActivity(null, {
    shopId,
    actor: user,
    action: "product.deleted",
    entityType: "product",
    entityId: productId,
    summary: `Deleted ${product.name} (${product.quantity} in stock)`,
  });
  await Promise.all(product.images.map((img) => deleteImage(img.publicId)));
};

const addImages = async (shopId, productId, user, files) => {
  const { product, role } = await loadProduct(shopId, productId, user.id, "product.edit");
  const room = UPLOADS.maxImagesPerProduct - product.images.length;
  if (files.length > room) throw tooManyPhotos(room);

  const start = product.images.reduce((max, img) => Math.max(max, img.position + 1), 0);
  const saved = await saveImages(files.map((f) => f.buffer), `products/${productId}`);
  try {
    await prisma.productImage.createMany({
      data: saved.map((s, i) => ({ productId, url: s.url, publicId: s.publicId, position: start + i })),
    });
  } catch (err) {
    await deleteImages(saved);
    throw err;
  }
  return serializeForRole(await findProductInShop(prisma, shopId, productId), role);
};

const removeImage = async (shopId, productId, imageId, user) => {
  const { product, role } = await loadProduct(shopId, productId, user.id, "product.edit");
  const image = product.images.find((img) => img.id === imageId);
  if (!image) throw new AppError(404, "Photo not found");
  await prisma.productImage.delete({ where: { id: imageId } });
  await deleteImage(image.publicId);
  return serializeForRole(await findProductInShop(prisma, shopId, productId), role);
};

const getPublicProduct = async (productId) => {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: {
      ...publicProductSelect,
      isActive: true,
      category: { select: { id: true, name: true, slug: true } },
      shop: {
        select: {
          id: true, type: true, name: true, slug: true, phone: true, whatsapp: true, latitude: true, longitude: true,
          building: true, floor: true, line: true, shopNumber: true, landmark: true, area: true, addressLine: true,
          status: true, closedUntil: true, closedNote: true, hours: true, logoUrl: true, subdomain: true,
        },
      },
    },
  });
  if (!product || !product.isActive || product.shop.status === "SUSPENDED") {
    throw new AppError(404, "Product not found");
  }
  const { isActive, shop, ...rest } = product;
  const [withSale] = await withFlash(shop.id, [serializePublicProduct(rest)]);
  return { ...withSale, shop: withLiveStatus(shop) };
};

// Prices older than this get a nudge. Markets move; a stale price loses buyers' trust.
const STALE_DAYS = 30;
const stalePrices = async (shopId, userId) => {
  await getShopAccess(shopId, userId, "product.edit");
  return prisma.product.findMany({
    where: { shopId, isActive: true, priceMode: "SHOWN", priceUpdatedAt: { lt: new Date(Date.now() - STALE_DAYS * 86_400_000) } },
    orderBy: { priceUpdatedAt: "asc" },
    take: 50,
    select: { id: true, name: true, priceKobo: true, priceUpdatedAt: true, quantity: true, images: { orderBy: { position: "asc" }, take: 1, select: { url: true } } },
  });
};

// The seller checked the price and it's still right.
const confirmPrice = async (shopId, user, productId) => {
  await getShopAccess(shopId, user.id, "product.edit");
  const { count } = await prisma.product.updateMany({ where: { id: productId, shopId }, data: { priceUpdatedAt: new Date() } });
  if (!count) throw new AppError(404, "Product not found");
  return { ok: true, priceUpdatedAt: new Date() };
};

module.exports = {
  stalePrices,
  confirmPrice,
  findByBarcode,
  listProducts,
  getOwnedProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  addImages,
  removeImage,
  getPublicProduct,
  resolvePrice,
  syncProductQuantity,
  findProductInShop,
};
