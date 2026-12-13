const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeNigerianPhone } = require("../src/utils/phone");

test("normalises common Nigerian formats to E.164", () => {
  for (const input of ["08031234567", "8031234567", "2348031234567", "+2348031234567", "+234 803 123 4567", "0803-123-4567"]) {
    assert.equal(normalizeNigerianPhone(input), "+2348031234567", input);
  }
});

test("accepts 070, 080, 081, 090 and 091 prefixes", () => {
  for (const prefix of ["070", "080", "081", "090", "091"]) {
    assert.ok(normalizeNigerianPhone(`${prefix}12345678`), prefix);
  }
});

test("rejects landlines, short numbers and junk", () => {
  for (const input of ["01234567890", "0803123456", "080312345678", "+1 555 123 4567", "abc", "", null, 8031234567]) {
    assert.equal(normalizeNigerianPhone(input), null, String(input));
  }
});
