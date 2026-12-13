const express = require("express");
const controller = require("./product.controller");

// Mounted at /api/public/products.
const router = express.Router();
router.get("/:productId", controller.getPublic);

module.exports = router;
