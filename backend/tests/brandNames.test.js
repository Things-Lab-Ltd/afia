const { test } = require("node:test");
const assert = require("node:assert/strict");
const { looksLikeAfia } = require("../src/utils/brandNames");
const { RESERVED } = require("../src/modules/shops/subdomain.service");

test("usernames that pass as Afia are blocked", () => {
  for (const n of ["gaafia", "gafia", "gaafia-ng", "gaafiang", "gaafia-store", "real-gaafia", "ga-afia", "afia", "afia-ng", "afiang", "afia-support", "afiasupport", "official-afia", "officialafia", "afia-help", "afia-team"])
    assert.equal(looksLikeAfia(n), true, n);
  for (const n of ["staging", "api", "afia", "gaafia", "gafia"]) assert.ok(RESERVED.has(n), n);
});

test("real shop names with Afia in them still work", () => {
  for (const n of ["afias-kitchen", "afia-beauty", "mama-afia-fabrics", "rafia-bags", "ada-fabrics"])
    assert.equal(looksLikeAfia(n), false, n);
});
