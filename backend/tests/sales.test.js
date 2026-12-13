require("./helpers");
const test = require("node:test");
const assert = require("node:assert/strict");
const { computeTotals, quantitiesByProduct } = require("../src/modules/sales/invoice.service");
const { createInvoiceSchema, stockSchema } = require("../src/modules/sales/invoice.schemas");
const { periodStarts } = require("../src/utils/time");

test("totals add lines, take off discount, add delivery", () => {
  const lines = [{ unitPriceKobo: 1000, quantity: 3 }, { unitPriceKobo: 250, quantity: 2 }];
  assert.deepEqual(computeTotals(lines, 500, 200), { subtotalKobo: 3500, discountKobo: 500, deliveryKobo: 200, totalKobo: 3200 });
});

test("a discount bigger than the bill is refused", () => {
  assert.throws(() => computeTotals([{ unitPriceKobo: 100, quantity: 1 }], 500, 0), /Discount is more than the total/);
});

test("totals beyond exact JavaScript numbers are refused", () => {
  assert.throws(() => computeTotals([{ unitPriceKobo: 100_000_000_000, quantity: 100_000 }]), /too large/);
});

test("quantities are summed per product across lines; free-text lines are ignored", () => {
  const totals = quantitiesByProduct([
    { productId: "a", quantity: 1 },
    { productId: "b", quantity: 2 },
    { productId: "a", quantity: 3 },
    { productId: null, quantity: 9 },
  ]);
  assert.deepEqual([...totals], [["a", 4], ["b", 2]]);
});

test("Enugu day starts at 23:00 UTC the evening before", () => {
  const { today, week, month } = periodStarts(new Date("2026-12-09T22:30:00Z")); // 23:30 WAT, Wednesday
  assert.equal(today.toISOString(), "2026-12-08T23:00:00.000Z");
  assert.equal(week.toISOString(), "2026-12-06T23:00:00.000Z"); // Monday 7 Dec, WAT
  assert.equal(month.toISOString(), "2026-11-30T23:00:00.000Z");
});

test("just after midnight in Enugu is already the next day", () => {
  const { today } = periodStarts(new Date("2026-12-09T23:30:00Z")); // 00:30 WAT on the 10th
  assert.equal(today.toISOString(), "2026-12-09T23:00:00.000Z");
});

const uuid = "8f1c2a4e-3b5d-4c6e-8f7a-9b0c1d2e3f4a";

test("an invoice needs items, each a product or a priced description", () => {
  assert.equal(createInvoiceSchema.safeParse({ items: [] }).success, false);
  assert.equal(createInvoiceSchema.safeParse({ items: [{ description: "Fitting", quantity: 1 }] }).success, false);
  assert.equal(createInvoiceSchema.safeParse({ items: [{ description: "Fitting", unitPriceKobo: 5000, quantity: 1 }] }).success, true);
  assert.equal(createInvoiceSchema.safeParse({ items: [{ productId: uuid, quantity: 0 }] }).success, false);
});

test("invoice defaults and customer phone normalising", () => {
  const inv = createInvoiceSchema.parse({ customer: { name: "Chioma", phone: "0812 345 6789" }, items: [{ productId: uuid, quantity: 2 }] });
  assert.equal(inv.customer.phone, "+2348123456789");
  assert.equal(inv.discountKobo, 0);
  assert.equal(inv.force, false);
  assert.equal(createInvoiceSchema.safeParse({ customer: { phone: "123" }, items: [{ productId: uuid, quantity: 1 }] }).success, false);
});

test("paid sales need a known payment method", () => {
  const base = { items: [{ productId: uuid, quantity: 1 }] };
  assert.equal(createInvoiceSchema.safeParse({ ...base, paid: { method: "TRANSFER" } }).success, true);
  assert.equal(createInvoiceSchema.safeParse({ ...base, paid: { method: "CHEQUE" } }).success, false);
});

test("stock changes can't be zero and use known reasons", () => {
  assert.equal(stockSchema.safeParse({ change: 0, reason: "RESTOCK" }).success, false);
  assert.equal(stockSchema.safeParse({ change: 5, reason: "SALE" }).success, false);
  assert.equal(stockSchema.safeParse({ change: -2, reason: "ADJUSTMENT" }).success, true);
});
