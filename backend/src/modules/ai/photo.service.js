const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { getShopAccess } = require("../access/access.service");
const { provider } = require("./aiProvider");

const clip = (s, n) => String(s ?? "").trim().slice(0, n);

// Photo in, suggested product details out. Nothing is saved: the seller checks the form and saves.
const productFromPhoto = async (shopId, userId, file) => {
  await getShopAccess(shopId, userId, "product.edit");
  const ai = provider();
  if (!ai) throw new AppError(503, "Reading photos isn't available right now");
  if (!file) throw new AppError(400, "Add a photo");
  // Each reading costs money: a fair cap per shop and per person.
  await limit(`ai:photo:shop:${shopId}`, 100, 86_400_000, "That's a lot of photos today. Try again tomorrow.");
  await limit(`ai:photo:user:${userId}`, 20, 3_600_000, "Too many photos in an hour. Try again soon.");

  // Loaded when first used, so starting the server stays quick.
  const sharp = require("sharp");
  const Anthropic = require("@anthropic-ai/sdk");
  let jpeg;
  try {
    // Small JPEG: enough to read labels, cheap to send. Also strips anything that isn't pixels.
    jpeg = await sharp(file.buffer, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  } catch {
    throw new AppError(400, "That photo couldn't be read. Try another.");
  }
  const categories = await prisma.category.findMany({ select: { id: true, slug: true, name: true }, orderBy: { name: "asc" } });

  let out;
  try {
    out = await ai.readProduct({ jpegBase64: jpeg.toString("base64"), categories });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) throw new AppError(503, "Photo reading is busy. Try again in a minute.");
    if (err instanceof Anthropic.APIError || err instanceof SyntaxError) {
      console.error("ai photo:", err.status ?? "", err.message);
      throw new AppError(502, "Couldn't read the photo. Fill the details in yourself, or try again.");
    }
    throw err;
  }
  if (!out || !out.isProduct) throw new AppError(422, "We couldn't see a product in that photo. Try a closer, brighter photo.");
  const category = categories.find((c) => c.slug === out.categorySlug);
  return {
    name: clip(out.name, 120),
    description: clip(out.description, 1000),
    brand: clip(out.brand, 80) || null,
    categoryId: category?.id ?? null,
    variantHints: (Array.isArray(out.variantHints) ? out.variantHints : []).map((v) => clip(v, 40)).filter(Boolean).slice(0, 6),
    provider: ai.name,
  };
};

const aiStatus = () => ({ photoToProduct: Boolean(provider()) });

module.exports = { productFromPhoto, aiStatus };
