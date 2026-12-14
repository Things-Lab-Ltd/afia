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
  // Short, and never for an empty list: browsers that loaded it before categories were added would
  // otherwise keep showing none.
  res.set("Cache-Control", categories.length ? "public, max-age=300" : "no-store");
  res.json({ categories });
});

module.exports = router;
