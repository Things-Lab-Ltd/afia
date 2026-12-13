// Runs against the real database (npm run db:start). Skipped when it isn't reachable.
require("dotenv").config({ quiet: true });
require("./helpers");
const test = require("node:test");
const assert = require("node:assert/strict");
const prisma = require("../src/config/prismaClient");

const score = async (query, target) => {
  const [row] = await prisma.$queryRaw`SELECT afia_text_score(${query}, ${target}) AS s`;
  return row.s;
};

test("afia_text_score", async (t) => {
  try {
    await prisma.$queryRaw`SELECT afia_text_score('a', 'a')`;
  } catch {
    t.skip("database with migrations not available");
    return;
  }

  await t.test("exact and prefix words score high", async () => {
    assert.equal(await score("chair", "Office chair mesh"), 1);
    assert.equal(await score("cha", "Office chair mesh"), 0.9);
  });

  await t.test("common typos still match", async () => {
    for (const [q, name] of [["chiar", "Visitor chair"], ["cemnt", "Dangote cement 50kg"], ["samsng", "Samsung Galaxy A15"]]) {
      assert.ok((await score(q, name)) >= 0.5, `${q} -> ${name}`);
    }
  });

  await t.test("near-misses don't match", async () => {
    for (const [q, name] of [["chiar", "Fast charger 25W"], ["ofice", "Rice 50kg bag"], ["chiar", "Car battery"]]) {
      assert.ok((await score(q, name)) < 0.5, `${q} -> ${name}`);
    }
  });

  await t.test("multi-word queries average their words", async () => {
    assert.equal(await score("office chair", "Executive office chair"), 1);
    assert.equal(await score("office lamp", "Executive office chair"), 0.5);
  });

  await prisma.$disconnect();
});
