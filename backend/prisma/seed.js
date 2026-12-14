// Seeds the two-level category tree. Safe to run more than once.
const prisma = require("../src/config/prismaClient");
const { slugify } = require("../src/utils/slug");

const { CATEGORIES } = require("./categories");

const main = async () => {
  for (const [parentName, children] of Object.entries(CATEGORIES)) {
    const parent = await prisma.category.upsert({
      where: { slug: slugify(parentName) },
      update: { name: parentName },
      create: { name: parentName, slug: slugify(parentName) },
    });
    for (const name of children) {
      const slug = `${parent.slug}-${slugify(name)}`;
      await prisma.category.upsert({
        where: { slug },
        update: { name, parentId: parent.id },
        create: { name, slug, parentId: parent.id },
      });
    }
  }
  console.log("Categories seeded");
};

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
