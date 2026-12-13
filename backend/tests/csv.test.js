const test = require("node:test");
const assert = require("node:assert/strict");
const { cell, row } = require("../src/utils/csv");

test("csv: quotes, newlines and formula injection", () => {
  assert.equal(cell('Ada "Mama" Ngozi'), '"Ada ""Mama"" Ngozi"');
  assert.equal(cell("Line 1\nLine 2"), '"Line 1\nLine 2"');
  assert.equal(cell("=HYPERLINK(\"http://x\")"), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(cell("+2348031234567"), "'+2348031234567");
  assert.equal(cell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(cell("-1500.50"), "-1500.50", "negative numbers stay numbers");
  assert.equal(cell(null), "");
  assert.equal(row(["a", 1, null]), "a,1,\r\n");
});
