const test = require("node:test");
const assert = require("node:assert/strict");
const { createShopSchema, updateShopSchema } = require("../src/modules/shops/shop.schemas");
const { createProductSchema, updateProductSchema } = require("../src/modules/products/product.schemas");
const { searchQuerySchema, nearbyQuerySchema } = require("../src/modules/discovery/discovery.schemas");
const { resolvePrice } = require("../src/modules/products/product.service");

const validShop = { name: "Ada Fabrics", phone: "08031234567", latitude: 6.4413, longitude: 7.4988 };

test("a shop needs a pin anywhere in Nigeria, and a real state", () => {
  assert.equal(createShopSchema.safeParse(validShop).success, true);
  assert.equal(createShopSchema.safeParse({ ...validShop, latitude: 6.5244, longitude: 3.3792, state: "Lagos" }).success, true);
  assert.equal(createShopSchema.safeParse({ ...validShop, latitude: 5.6037, longitude: -0.187 }).success, false); // Accra
  assert.equal(createShopSchema.safeParse({ ...validShop, state: "Lagos State" }).success, false);
  assert.equal(createShopSchema.safeParse({ ...validShop, latitude: undefined }).success, false);
});

test("shop phone numbers are normalised and blank text becomes null", () => {
  const shop = createShopSchema.parse({ ...validShop, whatsapp: "0803 123 4567", landmark: "  " });
  assert.equal(shop.phone, "+2348031234567");
  assert.equal(shop.whatsapp, "+2348031234567");
  assert.equal(shop.landmark, null);
});

test("shop hours use 24-hour times, null for closed days", () => {
  assert.equal(createShopSchema.safeParse({ ...validShop, hours: { mon: { open: "08:00", close: "18:00" }, sun: null } }).success, true);
  assert.equal(createShopSchema.safeParse({ ...validShop, hours: { mon: { open: "8am", close: "6pm" } } }).success, false);
});

test("updating a pin needs both coordinates", () => {
  assert.equal(updateShopSchema.safeParse({ latitude: 6.45 }).success, false);
  assert.equal(updateShopSchema.safeParse({ latitude: 6.45, longitude: 7.5 }).success, true);
  assert.equal(updateShopSchema.safeParse({ name: "New name" }).success, true);
});

test("a shown-price product needs a price", () => {
  assert.equal(createProductSchema.safeParse({ name: "Office chair", quantity: 3 }).success, false);
  const ok = createProductSchema.parse({ name: "Office chair", priceKobo: 4500000, quantity: 3 });
  assert.equal(ok.priceMode, "SHOWN");
  assert.equal(ok.isActive, true);
});

test("call-for-price products drop any price sent", () => {
  const p = createProductSchema.parse({ name: "Generator", priceMode: "CALL_FOR_PRICE", priceKobo: 100 });
  assert.equal(p.priceKobo, null);
  assert.equal(p.quantity, 0);
});

test("prices are positive whole kobo and quantity is not negative", () => {
  assert.equal(createProductSchema.safeParse({ name: "Chair", priceKobo: 10.5 }).success, false);
  assert.equal(createProductSchema.safeParse({ name: "Chair", priceKobo: 0 }).success, false);
  assert.equal(createProductSchema.safeParse({ name: "Chair", priceKobo: 100, quantity: -1 }).success, false);
});

test("product updates apply no defaults", () => {
  assert.deepEqual(updateProductSchema.parse({ quantity: 4 }), { quantity: 4 });
});

test("resolvePrice keeps a shown product priced", () => {
  const current = { priceMode: "CALL_FOR_PRICE", priceKobo: null };
  assert.throws(() => resolvePrice(current, { priceMode: "SHOWN" }), /Enter a price/);
  assert.deepEqual(resolvePrice(current, { priceMode: "SHOWN", priceKobo: 500 }), { priceMode: "SHOWN", priceKobo: 500 });
  assert.deepEqual(resolvePrice({ priceMode: "SHOWN", priceKobo: 500 }, { priceMode: "CALL_FOR_PRICE" }), { priceMode: "CALL_FOR_PRICE", priceKobo: null });
  assert.deepEqual(resolvePrice({ priceMode: "SHOWN", priceKobo: 500 }, { priceKobo: 700 }), { priceMode: "SHOWN", priceKobo: 700 });
});

test("search query coerces coordinates and radius", () => {
  const q = searchQuerySchema.parse({ q: "chair", lat: "6.44", lng: "7.49", radius: "3" });
  assert.deepEqual(q, { q: "chair", lat: 6.44, lng: 7.49, radius: 3000 });
  assert.equal(searchQuerySchema.safeParse({ q: "c" }).success, false);
  assert.equal(searchQuerySchema.safeParse({ q: "chair", lat: "6.44" }).success, false);
  assert.equal(nearbyQuerySchema.safeParse({ radius: "2" }).success, false);
});
