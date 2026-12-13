const crypto = require("crypto");

const slugify = (text) =>
  String(text)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "shop";

// Short random suffix keeps shop slugs unique without a lookup loop.
const uniqueSlug = (text) => `${slugify(text)}-${crypto.randomBytes(3).toString("hex")}`;

module.exports = { slugify, uniqueSlug };
