const express = require("express");
const prisma = require("../../config/prismaClient");

// Mounted at /api/categories. Returns top-level categories with their children.
const router = express.Router();

router.get("/", async (req, res) => {
  const categories = await prisma.category.findMany({
    where: { parentId: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      slug: true,
      children: { orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } },
    },
  });
  res.set("Cache-Control", "public, max-age=3600");
  res.json({ categories });
});

module.exports = router;
