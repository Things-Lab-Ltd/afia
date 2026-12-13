const multer = require("multer");
const AppError = require("../utils/AppError");

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err instanceof AppError) {
    return res
      .status(err.status)
      .json({ message: err.message, ...(err.code && { code: err.code }), ...(err.details && { errors: err.details }) });
  }

  if (err instanceof multer.MulterError) {
    return res.status(400).json({ message: err.message });
  }

  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Invalid JSON body" });
  }

  console.error(err);
  return res.status(500).json({ message: "Something went wrong" });
};

module.exports = errorHandler;
