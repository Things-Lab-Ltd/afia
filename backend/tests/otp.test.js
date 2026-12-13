require("./helpers");
const test = require("node:test");
const assert = require("node:assert/strict");
const { generateCode, hashCode, codesMatch } = require("../src/modules/auth/otp.service");

test("codes are always 6 digits", () => {
  for (let i = 0; i < 500; i++) assert.match(generateCode(), /^\d{6}$/);
});

test("hash depends on both phone and code", () => {
  const a = hashCode("+2348031234567", "123456");
  assert.equal(a, hashCode("+2348031234567", "123456"));
  assert.notEqual(a, hashCode("+2348031234567", "123457"));
  assert.notEqual(a, hashCode("+2348031234568", "123456"));
  assert.doesNotMatch(a, /123456/);
});

test("codesMatch compares hashes safely", () => {
  const a = hashCode("+2348031234567", "123456");
  assert.equal(codesMatch(a, a), true);
  assert.equal(codesMatch(a, hashCode("+2348031234567", "000000")), false);
  assert.equal(codesMatch(a, "abcd"), false);
});
