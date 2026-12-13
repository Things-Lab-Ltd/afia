const test = require("node:test");
const assert = require("node:assert/strict");
const { saleLimitBreaches } = require("../src/modules/sales/limits");

const line = (o) => ({ description: "Sandal", quantity: 1, listUnitKobo: 10_000, unitPriceKobo: 10_000, minUnitKobo: null, ...o });

test("no discount, no breach", () => {
  assert.deepEqual(saleLimitBreaches([line()], 0, 0), []);
});

test("any discount breaches a 0% limit", () => {
  const b = saleLimitBreaches([line()], 1, 0);
  assert.equal(b.length, 1);
  assert.equal(b[0].kind, "DISCOUNT");
});

test("discount within the limit is allowed, over it is not", () => {
  // 5% of ₦100 is ₦5.
  assert.deepEqual(saleLimitBreaches([line()], 500, 500), []);
  assert.equal(saleLimitBreaches([line()], 501, 500).length, 1);
});

test("a lowered line price counts as discount", () => {
  assert.equal(saleLimitBreaches([line({ unitPriceKobo: 9_000 })], 0, 500)[0].kind, "DISCOUNT");
  assert.deepEqual(saleLimitBreaches([line({ unitPriceKobo: 9_600 })], 0, 500), []);
});

test("price rises on one line offset cuts on another", () => {
  const lines = [line({ unitPriceKobo: 12_000 }), line({ unitPriceKobo: 8_000 })];
  assert.deepEqual(saleLimitBreaches(lines, 0, 0), []);
});

test("free-text lines carry no list price and no discount of their own", () => {
  assert.deepEqual(saleLimitBreaches([line({ listUnitKobo: null, unitPriceKobo: 1 })], 0, 0), []);
});

test("minimum price: only below both the minimum and the listed price", () => {
  // Under the minimum but at the owner's own (bulk) price: allowed.
  assert.deepEqual(saleLimitBreaches([line({ listUnitKobo: 8_000, unitPriceKobo: 8_000, minUnitKobo: 9_000 })], 0, 10_000), []);
  const b = saleLimitBreaches([line({ unitPriceKobo: 8_500, minUnitKobo: 9_000 })], 0, 10_000);
  assert.deepEqual(b.map((x) => x.kind), ["MIN_PRICE"]);
  assert.ok(!b[0].message.includes("90"), "the message must not reveal the minimum");
});

test("call-for-price lines are checked against the minimum", () => {
  const b = saleLimitBreaches([line({ listUnitKobo: null, unitPriceKobo: 5_000, minUnitKobo: 6_000 })], 0, 0);
  assert.deepEqual(b.map((x) => x.kind), ["MIN_PRICE"]);
});

test("huge invoices don't overflow the allowance", () => {
  const big = line({ listUnitKobo: 9e14, unitPriceKobo: 9e14 });
  assert.deepEqual(saleLimitBreaches([big], 9e13, 1_000), []);
});
