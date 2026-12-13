const multer = require("multer");
const AppError = require("../utils/AppError");
const { UPLOADS } = require("../config/constants");

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOADS.maxFileBytes, files: UPLOADS.maxImagesPerProduct },
  fileFilter: (req, file, cb) => {
    if (ALLOWED.has(file.mimetype)) return cb(null, true);
    cb(new AppError(400, "Only JPEG, PNG, WebP or HEIC images are allowed"));
  },
});

module.exports = upload;
