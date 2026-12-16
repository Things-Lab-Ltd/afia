// Demo data for local testing: one owner with shops across Enugu, each with a few products.
// Coordinates are approximate area centres, not real businesses. Re-running replaces the demo owner's shops.
require("dotenv").config({ quiet: true });
const sharp = require("sharp");
const prisma = require("../src/config/prismaClient");
const { uniqueSlug } = require("../src/utils/slug");
const { suggestFor } = require("../src/modules/shops/subdomain.service");
const { saveImage } = require("../src/services/storage.service");

const DEMO_PHONE = "+2348000000001";

const SHOPS = [
  {
    name: "Ada Fabrics", category: "fashion", area: "Ogbete Main Market", lat: 6.4429, lng: 7.4892,
    building: "Ogbete Main Market", floor: "Ground", shopNumber: "C14", landmark: "Line C, near the textile gate",
    products: [["Ankara wax print (6 yards)", "fashion-fabrics", 1800000, 40], ["Swiss lace", "fashion-fabrics", 4500000, 12], ["George wrapper", "fashion-fabrics", 6500000, 5]],
  },
  {
    name: "Coal City Phones", category: "phones-and-electronics", area: "Ogui Road", lat: 6.4385, lng: 7.4968,
    addressLine: "21 Ogui Road", landmark: "Opposite the old Presidential Hotel junction",
    products: [["Tecno Spark 20", "phones-and-electronics-phones-and-tablets", 16500000, 8], ["Samsung Galaxy A15", "phones-and-electronics-phones-and-tablets", 23000000, 4], ["Fast charger 25W", "phones-and-electronics-accessories", 800000, 30], ["iPhone 13 (UK used)", "phones-and-electronics-phones-and-tablets", null, 2]],
  },
  {
    name: "Haven Office Furniture", category: "home-and-furniture", area: "New Haven", lat: 6.4537, lng: 7.5165,
    addressLine: "Chime Avenue", landmark: "Beside the filling station",
    products: [["Executive office chair", "home-and-furniture-furniture", 9500000, 6], ["Office table 1.4m", "home-and-furniture-furniture", 12000000, 3], ["Visitor chair", "home-and-furniture-furniture", 3500000, 0]],
  },
  {
    name: "Layout Pharmacy", category: "health-and-beauty", area: "Independence Layout", lat: 6.4295, lng: 7.5155,
    addressLine: "Bisala Road", landmark: "Near the roundabout",
    products: [["Paracetamol 500mg (pack)", "health-and-beauty-pharmacy", 50000, 200], ["Vitamin C 1000mg", "health-and-beauty-pharmacy", 350000, 60]],
  },
  {
    name: "Abakpa Building Materials", category: "building-materials", area: "Abakpa Nike", lat: 6.4875, lng: 7.5295,
    addressLine: "Nike Lake Road", landmark: "After the market junction",
    products: [["Dangote cement 50kg", "building-materials-cement-and-blocks", 950000, 300], ["Floor tiles 60x60 (carton)", "building-materials-tiles", 1400000, 80], ["PVC pipe 4 inch", "building-materials-plumbing", 450000, 120]],
  },
  {
    name: "Trans-Ekulu Mini Mart", category: "food-and-groceries", area: "Trans-Ekulu", lat: 6.4718, lng: 7.5178,
    addressLine: "Ekulu Avenue", landmark: "Opposite the church",
    products: [["Rice 50kg bag", "food-and-groceries-foodstuff", 8500000, 15], ["Vegetable oil 5L", "food-and-groceries-provisions", 1350000, 25], ["Garri (paint bucket)", "food-and-groceries-foodstuff", 250000, 40]],
  },
  {
    name: "Uwani Auto Spares", category: "auto", area: "Uwani", lat: 6.4282, lng: 7.4935,
    addressLine: "Agbani Road", landmark: "Near the mechanic village entrance",
    products: [["Toyota Corolla brake pads", "auto-spare-parts", 1800000, 10], ["Car battery 75Ah", "auto-spare-parts", null, 6]],
  },
  {
    name: "GRA Books and Stationery", category: "office-and-school", area: "GRA", lat: 6.4565, lng: 7.5025,
    addressLine: "Okpara Avenue", landmark: "Close to the bank",
    products: [["A4 paper (ream)", "office-and-school-stationery", 650000, 100], ["Exercise books (dozen)", "office-and-school-stationery", 300000, 50]],
  },
];

const PALETTE = ["#0f766e", "#b45309", "#7c3aed", "#be123c", "#1d4ed8", "#15803d"];

// A plain coloured tile with the product name, so the UI has something to show.
const placeholder = (name, i) => {
  const words = name.replace(/[&<>]/g, "").split(" ").slice(0, 3).join(" ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800">
    <rect width="800" height="800" fill="${PALETTE[i % PALETTE.length]}"/>
    <text x="400" y="420" font-family="sans-serif" font-size="56" fill="#fff" text-anchor="middle">${words}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
};

const main = async () => {
  const categories = Object.fromEntries((await prisma.category.findMany()).map((c) => [c.slug, c.id]));
  if (!Object.keys(categories).length) throw new Error("Run `npm run db:seed` first to create categories.");

  const owner = await prisma.user.upsert({
    where: { phone: DEMO_PHONE },
    update: {},
    create: { phone: DEMO_PHONE, name: "Demo Owner" },
  });
  await prisma.shop.deleteMany({ where: { ownerId: owner.id } });

  let n = 0;
  for (const [index, s] of SHOPS.entries()) {
    const shop = await prisma.shop.create({
      data: {
        ownerId: owner.id,
        name: s.name,
        slug: uniqueSlug(s.name),
        // The store's username, picked the same way the app suggests one for a new shop.
        subdomain: await suggestFor(prisma, s.name),
        categoryId: categories[s.category] ?? null,
        phone: DEMO_PHONE,
        whatsapp: DEMO_PHONE,
        latitude: s.lat,
        longitude: s.lng,
        area: s.area,
        building: s.building ?? null,
        floor: s.floor ?? null,
        shopNumber: s.shopNumber ?? null,
        addressLine: s.addressLine ?? null,
        landmark: s.landmark ?? null,
        hours: { mon: { open: "08:00", close: "18:00" }, tue: { open: "08:00", close: "18:00" }, wed: { open: "08:00", close: "18:00" }, thu: { open: "08:00", close: "18:00" }, fri: { open: "08:00", close: "18:00" }, sat: { open: "09:00", close: "17:00" }, sun: null },
        // Every other shop verified, so both pin colours show on the map.
        status: index % 2 === 0 ? "VERIFIED" : "UNVERIFIED",
        verifiedAt: index % 2 === 0 ? new Date() : null,
      },
    });

    for (const [name, categorySlug, priceKobo, quantity] of s.products) {
      const product = await prisma.product.create({
        data: {
          shopId: shop.id,
          categoryId: categories[categorySlug] ?? null,
          name,
          priceKobo,
          priceMode: priceKobo == null ? "CALL_FOR_PRICE" : "SHOWN",
          quantity,
        },
      });
      const image = await saveImage(await placeholder(name, n++), `products/${product.id}`);
      await prisma.productImage.create({ data: { productId: product.id, url: image.url, publicId: image.publicId } });
    }
  }

  console.log(`Demo data ready: ${SHOPS.length} shops, ${n} products. Log in as 0800 000 0001 (code prints in the API terminal).`);
};

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
