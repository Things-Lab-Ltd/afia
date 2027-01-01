const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { UPLOADS } = require("../config/constants");
const AppError = require("../utils/AppError");

const LOCAL_DIR = path.join(__dirname, "../../public/uploads");

// CLOUDINARY_URL must be cloudinary://<api key>:<api secret>@<cloud name>. The Cloudinary library reads
// it when first loaded and crashes (or fails later with "Must supply api_key") on a bad value, so it's
// checked here first and the library is only loaded once the value is right. Never logs the secret.
const cloudinaryProblem = () => {
  const raw = process.env.CLOUDINARY_URL;
  if (!raw) return null;
  if (raw !== raw.trim()) return "has spaces or a line break around it";
  if (/^["']/.test(raw)) return "is wrapped in quotes; paste it without them";
  if (/^CLOUDINARY_URL=/i.test(raw)) return 'starts with "CLOUDINARY_URL="; paste only the part from cloudinary://';
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "isn't a cloudinary:// address";
  }
  if (url.protocol !== "cloudinary:") return "must start with cloudinary://";
  if (!url.username || !url.password || !url.hostname) return "is missing the API key, API secret or cloud name (cloudinary://<api key>:<api secret>@<cloud name>)";
  if (/[<>*]/.test(decodeURIComponent(url.username + url.password))) return "still has the <api key>/<api secret> placeholders or hidden stars in it; copy the real key and secret";
  return null;
};
const CLOUDINARY_PROBLEM = cloudinaryProblem();
if (CLOUDINARY_PROBLEM) console.error(`CLOUDINARY_URL ${CLOUDINARY_PROBLEM}. Photo uploads are off until it's fixed.`);
let cloudinaryLib = null;
const cloudinary = () => (cloudinaryLib ??= require("cloudinary").v2);

const useCloudinary = () => Boolean(process.env.CLOUDINARY_URL);
// A plain message for the person uploading; the details are in the server log.
const uploadsBroken = () => new AppError(503, "Photo uploads aren't working right now. Please try again later.");

// Resizes to at most 1280px wide and re-encodes as WebP, which keeps photos small on slow networks.
// sharp is loaded when first used, so starting the server stays quick.
const toWebp = (buffer, width = UPLOADS.maxImageWidth) =>
  require("sharp")(buffer).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();

const uploadToCloudinary = (buffer, folder) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary().uploader.upload_stream(
      { folder: `afia/${folder}`, resource_type: "image", format: "webp" },
      (err, result) => (err ? reject(err) : resolve({ url: result.secure_url, publicId: result.public_id }))
    );
    stream.end(buffer);
  });

// Development fallback: files under public/uploads, served by express.static.
const uploadToDisk = async (buffer, folder) => {
  const dir = path.join(LOCAL_DIR, folder);
  await fs.mkdir(dir, { recursive: true });
  const name = `${crypto.randomUUID()}.webp`;
  await fs.writeFile(path.join(dir, name), buffer);
  const base = process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT || 4000}`;
  return { url: `${base}/uploads/${folder}/${name}`, publicId: `local:${folder}/${name}` };
};

const saveImage = async (buffer, folder, width) => {
  if (CLOUDINARY_PROBLEM) throw uploadsBroken();
  let webp;
  try {
    webp = await toWebp(buffer, width);
  } catch {
    // Damaged file, or a type that says image but isn't one.
    throw new AppError(400, "One of the photos couldn't be read. Try taking it again or choose another photo.");
  }
  try {
    return await (useCloudinary() ? uploadToCloudinary(webp, folder) : uploadToDisk(webp, folder));
  } catch (err) {
    // e.g. a wrong Cloudinary key, or no CLOUDINARY_URL on a host whose disk can't be written (Vercel).
    console.error(`[storage] upload failed: ${err.message}`);
    throw uploadsBroken();
  }
};

const deleteImage = async (publicId) => {
  if (!publicId) return;
  try {
    if (publicId.startsWith("local:")) {
      await fs.unlink(path.join(LOCAL_DIR, publicId.slice("local:".length)));
    } else if (useCloudinary() && !CLOUDINARY_PROBLEM) {
      await cloudinary().uploader.destroy(publicId);
    }
  } catch (err) {
    // A missing file shouldn't block deleting the record that pointed to it.
    console.warn(`[storage] could not delete ${publicId}: ${err.message}`);
  }
};

// Saves several images, all or none: if any one fails, the ones already saved are deleted again,
// so a failed upload never leaves stray files behind. Throws the first failure.
const saveImages = async (buffers, folder, width) => {
  const results = await Promise.allSettled(buffers.map((b) => saveImage(b, folder, width)));
  const saved = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
  const failed = results.find((r) => r.status === "rejected");
  if (failed) {
    await deleteImages(saved);
    throw failed.reason;
  }
  return saved;
};

const deleteImages = (saved) => Promise.all(saved.map((s) => deleteImage(s.publicId)));

module.exports = { saveImage, saveImages, deleteImage, deleteImages };
