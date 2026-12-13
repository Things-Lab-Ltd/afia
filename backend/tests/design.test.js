const test = require("node:test");
const assert = require("node:assert/strict");
const { designSchema, normalizeDesign, DEFAULT_DESIGN } = require("../src/modules/shops/design");

test("design: null and junk become the defaults", () => {
  assert.deepEqual(normalizeDesign(null, "PHYSICAL"), DEFAULT_DESIGN);
  const d = normalizeDesign({ theme: "<script>", accent: "red", sections: "x", about: { text: 5 } }, "PHYSICAL");
  assert.equal(d.theme, "market");
  assert.equal(d.accent, "red");
  assert.equal(d.about.text, "");
  assert.equal(d.sections.length, DEFAULT_DESIGN.sections.length);
});

test("design: products can't be hidden, physical-only sections drop for online shops", () => {
  const d = normalizeDesign({ sections: [{ type: "products", visible: false }, { type: "about", visible: true }] }, "ONLINE");
  assert.equal(d.sections.find((s) => s.type === "products").visible, true);
  assert.ok(!d.sections.some((s) => s.type === "location" || s.type === "hours"));
  // Stored order is kept; missing sections are added back.
  assert.equal(d.sections[d.sections.findIndex((s) => s.type === "products") + 1].type, "about");
  assert.ok(d.sections.some((s) => s.type === "socials"));
});

test("design: strict input", () => {
  const ok = { ...structuredClone(DEFAULT_DESIGN) };
  assert.equal(designSchema.safeParse(ok).success, true);
  assert.equal(designSchema.safeParse({ ...ok, css: "body{}" }).success, false);
  assert.equal(designSchema.safeParse({ ...ok, socials: { ...ok.socials, instagram: "https://evil.example" } }).success, false);
  assert.equal(designSchema.parse({ ...ok, socials: { ...ok.socials, instagram: "@mama_onyinye" } }).socials.instagram, "mama_onyinye");
  assert.equal(designSchema.safeParse({ ...ok, sections: [{ type: "about", visible: true }, { type: "about", visible: false }] }).success, false);
  assert.equal(designSchema.safeParse({ ...ok, featured: { title: "x", productIds: Array(9).fill("9bbd7284-7faa-4878-8412-acb6397d1107") } }).success, false);
});
