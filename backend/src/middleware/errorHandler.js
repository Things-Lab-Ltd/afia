const multer = require("multer");
const AppError = require("../utils/AppError");
const { UPLOADS } = require("../config/constants");
const { track } = require("../modules/telemetry/telemetry.service");

const UPLOAD_MESSAGES = {
  LIMIT_FILE_SIZE: `Each photo must be smaller than ${UPLOADS.maxFileBytes / (1024 * 1024)} MB.`,
  LIMIT_FILE_COUNT: `You can add up to ${UPLOADS.maxImagesPerProduct} photos at a time.`,
  LIMIT_UNEXPECTED_FILE: `You can add up to ${UPLOADS.maxImagesPerProduct} photos at a time.`,
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err instanceof AppError) {
    return res
      .status(err.status)
      .json({ message: err.message, ...(err.code && { code: err.code }), ...(err.details && { errors: err.details }) });
  }

  if (err instanceof multer.MulterError) {
    return res.status(400).json({ message: UPLOAD_MESSAGES[err.code] ?? "The photos didn't come through. Please try again." });
  }

  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Invalid JSON body" });
  }

  console.error(err);
  track("server.error", { userId: req.user?.id, path: `${req.method} ${req.originalUrl.split("?")[0]}`.slice(0, 300), props: { message: String(err.message || err).slice(0, 300) } });
  return res.status(500).json({ message: "Something went wrong" });
};

module.exports = errorHandler;
