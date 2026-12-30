const test = require("node:test");
const assert = require("node:assert/strict");
const { withShop } = require("../src/modules/notifications/push.service");

test("push alerts open in the shop they're about", () => {
  assert.equal(withShop("/dashboard/approvals", "s1"), "/dashboard/approvals?shop=s1");
  assert.equal(withShop("/dashboard/sales?tab=open", "s1"), "/dashboard/sales?tab=open&shop=s1");
  assert.equal(withShop("/dashboard", null), "/dashboard");
  // Buyers' alerts go to pages outside the dashboard and keep their link as is.
  assert.equal(withShop("/account/disputes/d1", "s1"), "/account/disputes/d1");
});
