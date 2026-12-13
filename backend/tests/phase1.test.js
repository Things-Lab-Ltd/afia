require("./helpers");
const test = require("node:test");
const assert = require("node:assert/strict");
const { tierPrice, unitPriceFor } = require("../src/utils/pricing");
const { can, permissionsFor } = require("../src/modules/access/permissions");
const { createShopSchema, updateShopSchema, closedSchema } = require("../src/modules/shops/shop.schemas");
const { createProductSchema, updateProductSchema } = require("../src/modules/products/product.schemas");
const { quantitiesByStockItem } = require("../src/modules/sales/invoice.service");
const { canUseFeature } = require("../src/config/plans");
const { naira } = require("../src/utils/money");

const tiers = [{ minQty: 6, priceKobo: 400000 }, { minQty: 12, priceKobo: 380000 }];

test("bulk price: the best tier the quantity reaches", () => {
  assert.equal(tierPrice(tiers, 5), null);
  assert.equal(tierPrice(tiers, 6), 400000);
  assert.equal(tierPrice(tiers, 20), 380000);
  assert.equal(tierPrice(null, 20), null);
});

test("unit price: variant price wins, then tiers, then the product price", () => {
  assert.equal(unitPriceFor({ productPriceKobo: 450000n, tiers, totalQty: 1 }), 450000);
  assert.equal(unitPriceFor({ productPriceKobo: 450000n, tiers, totalQty: 6 }), 400000);
  assert.equal(unitPriceFor({ productPriceKobo: 450000n, variantPriceKobo: 500000n, tiers, totalQty: 12 }), 500000);
  assert.equal(unitPriceFor({ productPriceKobo: null, tiers, totalQty: 12 }), null);
});

test("roles: staff sell but can't cancel, adjust stock, see costs or manage staff", () => {
  for (const p of ["sale.create", "sale.pay", "product.view", "customer.view"]) assert.ok(can("STAFF", p), p);
  for (const p of ["sale.cancel", "stock.adjust", "product.cost", "product.edit", "staff.manage", "activity.view", "reports.view"]) {
    assert.ok(!can("STAFF", p), p);
  }
  assert.ok(can("MANAGER", "sale.cancel") && can("MANAGER", "product.cost"));
  assert.ok(!can("MANAGER", "staff.manage") && !can("MANAGER", "shop.edit"));
  assert.ok(can("OWNER", "anything.at.all"));
  assert.ok(permissionsFor("OWNER").includes("staff.manage"));
  assert.ok(!can(undefined, "shop.view"));
});

test("online stores need no pin and drop any pin sent", () => {
  const base = { name: "Mama Onyinye", phone: "08031234567" };
  const online = createShopSchema.parse({ ...base, type: "ONLINE", latitude: 6.44, longitude: 7.5 });
  assert.equal(online.latitude, null);
  assert.equal(online.longitude, null);
  assert.equal(createShopSchema.safeParse({ ...base, type: "PHYSICAL" }).success, false);
  assert.equal(createShopSchema.parse({ ...base, latitude: 6.44, longitude: 7.5 }).type, "PHYSICAL");
  assert.equal(updateShopSchema.parse({ type: "ONLINE" }).latitude, null);
});

test("closed-today takes a date or null", () => {
  assert.ok(closedSchema.safeParse({ reopenOn: "2026-12-14" }).success);
  assert.ok(closedSchema.safeParse({ reopenOn: null }).success);
  assert.equal(closedSchema.safeParse({ reopenOn: "tomorrow" }).success, false);
});

test("bulk prices are sorted, cheaper as quantity grows, and below the normal price", () => {
  const p = createProductSchema.parse({ name: "Ankara", priceKobo: 450000, priceTiers: [tiers[1], tiers[0]] });
  assert.deepEqual(p.priceTiers.map((t) => t.minQty), [6, 12]);
  const rising = [{ minQty: 6, priceKobo: 400000 }, { minQty: 12, priceKobo: 420000 }];
  assert.equal(createProductSchema.safeParse({ name: "Ankara", priceKobo: 450000, priceTiers: rising }).success, false);
  assert.equal(createProductSchema.safeParse({ name: "Ankara", priceKobo: 350000, priceTiers: tiers }).success, false);
  assert.equal(createProductSchema.safeParse({ name: "Ankara", priceKobo: 450000, priceTiers: [{ minQty: 1, priceKobo: 1 }] }).success, false);
  const call = createProductSchema.parse({ name: "Gen", priceMode: "CALL_FOR_PRICE", priceTiers: tiers });
  assert.equal(call.priceTiers, null);
  assert.equal(updateProductSchema.parse({ priceTiers: [] }).priceTiers, null);
});

test("variants need different names; options are limited to 3", () => {
  const v = (name) => ({ name, quantity: 1 });
  assert.ok(createProductSchema.safeParse({ name: "Shoe", priceKobo: 100, variants: [v("41"), v("42")] }).success);
  assert.equal(createProductSchema.safeParse({ name: "Shoe", priceKobo: 100, variants: [v("41"), v("41")] }).success, false);
  const opts = ["a", "b", "c", "d"].map((name) => ({ name, values: ["x"] }));
  assert.equal(createProductSchema.safeParse({ name: "Shoe", priceKobo: 100, variantOptions: opts }).success, false);
});

test("stock is counted per variant, or per product without one", () => {
  const items = quantitiesByStockItem([
    { productId: "p1", variantId: "v1", quantity: 2 },
    { productId: "p1", variantId: "v2", quantity: 1 },
    { productId: "p1", variantId: "v1", quantity: 1 },
    { productId: "p2", quantity: 4 },
    { productId: null, quantity: 9 },
  ]);
  assert.deepEqual(items, [
    { productId: "p1", variantId: "v1", quantity: 3 },
    { productId: "p1", variantId: "v2", quantity: 1 },
    { productId: "p2", variantId: null, quantity: 4 },
  ]);
});

test("paid-plan switch is dormant: every feature is available", () => {
  assert.equal(canUseFeature("staff.accounts", {}), true);
});

test("naira formatting for activity summaries", () => {
  assert.equal(naira(450000), "₦4,500");
  assert.equal(naira(450050n), "₦4,500.50");
  assert.equal(naira(null), "—");
});
