// Seeds the two-level category tree. Safe to run more than once.
const prisma = require("../src/config/prismaClient");
const { slugify } = require("../src/utils/slug");

const CATEGORIES = {
  "Fashion": ["Fabrics", "Clothing", "Shoes", "Bags", "Jewellery and accessories", "Tailoring"],
  "Phones and electronics": ["Phones and tablets", "Computers", "Accessories", "TVs and audio", "Repairs"],
  "Home and furniture": ["Furniture", "Kitchenware", "Home decor", "Bedding"],
  "Building materials": ["Cement and blocks", "Tiles", "Plumbing", "Electrical", "Paint", "Doors and windows"],
  "Food and groceries": ["Foodstuff", "Provisions", "Drinks", "Bakery", "Fresh produce"],
  "Health and beauty": ["Cosmetics", "Hair", "Pharmacy", "Perfumes"],
  "Auto": ["Spare parts", "Tyres", "Car accessories"],
  "Office and school": ["Stationery", "Books", "Printing"],
  "Baby and kids": ["Baby items", "Toys", "School uniforms"],
  "Agriculture": ["Seeds and fertiliser", "Farm tools", "Livestock feed"],
};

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
