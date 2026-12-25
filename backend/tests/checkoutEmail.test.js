const test = require("node:test");
const assert = require("node:assert/strict");
const { placeOrderSchema } = require("../src/modules/orders/order.schemas");
const { payEmail } = require("../src/modules/payments/checkout.service");

// The buyer's own email goes to the payment provider (it sends the receipt); without one, a label.
test("payments use the buyer's email when they gave one", () => {
  assert.equal(payEmail({ customerEmail: "chika@gmail.com", customerPhone: "+2348031234567" }), "chika@gmail.com");
  const saved = process.env.PAY_EMAIL_DOMAIN;
  process.env.PAY_EMAIL_DOMAIN = "buyers.gaafia.ng";
  try {
    assert.equal(payEmail({ customerEmail: null, customerPhone: "+2348031234567" }), "2348031234567@buyers.gaafia.ng");
  } finally {
    if (saved === undefined) delete process.env.PAY_EMAIL_DOMAIN;
    else process.env.PAY_EMAIL_DOMAIN = saved;
  }
});

test("checkout email is optional and checked when given", () => {
  const base = { items: [{ productId: "3f0b9c3e-1d2a-4c5b-9e8f-0a1b2c3d4e5f", quantity: 1 }], fulfillment: "PICKUP", payment: "ON_DELIVERY", clientRef: "3f0b9c3e-1d2a-4c5b-9e8f-0a1b2c3d4e5a" };
  const ok = (buyer) => placeOrderSchema.safeParse({ ...base, buyer }).success;
  assert.ok(ok({ name: "Chika", phone: "08031234567" }), "no email");
  assert.ok(ok({ name: "Chika", phone: "08031234567", email: "" }), "empty email");
  assert.ok(ok({ name: "Chika", phone: "08031234567", email: "chika@gmail.com" }), "real email");
  assert.ok(!ok({ name: "Chika", phone: "08031234567", email: "not-an-email" }), "bad email refused");
});
