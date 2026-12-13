const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const sharp = require("sharp");
const cloudinary = require("cloudinary").v2;
const { UPLOADS } = require("../config/constants");

const LOCAL_DIR = path.join(__dirname, "../../public/uploads");

const useCloudinary = () => Boolean(process.env.CLOUDINARY_URL);

// Resizes to at most 1280px wide and re-encodes as WebP, which keeps photos small on slow networks.
const toWebp = (buffer, width = UPLOADS.maxImageWidth) =>
  sharp(buffer).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();

const uploadToCloudinary = (buffer, folder) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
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
  const webp = await toWebp(buffer, width);
  return useCloudinary() ? uploadToCloudinary(webp, folder) : uploadToDisk(webp, folder);
};

const deleteImage = async (publicId) => {
  if (!publicId) return;
  try {
    if (publicId.startsWith("local:")) {
      await fs.unlink(path.join(LOCAL_DIR, publicId.slice("local:".length)));
    } else if (useCloudinary()) {
      await cloudinary.uploader.destroy(publicId);
    }
  } catch (err) {
    // A missing file shouldn't block deleting the record that pointed to it.
    console.warn(`[storage] could not delete ${publicId}: ${err.message}`);
  }
};

module.exports = { saveImage, deleteImage };
