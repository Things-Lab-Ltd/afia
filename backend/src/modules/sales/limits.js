const { naira } = require("../../utils/money");

// Staff limits on a sale. Pure, so it can be tested without a database.
//
// Each line carries listUnitKobo (the price the shop set, after bulk prices; null for free-text
// lines and "call for price" products) and minUnitKobo (the owner's floor, if any).
// - Discount = the listed total minus what the customer pays before delivery. Price rises on one
//   line count against cuts on another: what matters to the owner is the money.
// - A line under its minimum price breaches only when it is also under the listed price, so an
//   owner's own bulk price never needs approval.
// Selling on credit is a risk to the owner's money, so staff need approval for it too.
const creditBreach = { type: "CREDIT", message: "Sold on credit: the customer pays later" };

const saleLimitBreaches = (lines, discountKobo, maxDiscountBps) => {
  const breaches = [];

  for (const l of lines) {
    if (l.minUnitKobo == null || l.unitPriceKobo >= l.minUnitKobo) continue;
    if (l.listUnitKobo != null && l.unitPriceKobo >= l.listUnitKobo) continue;
    breaches.push({ kind: "MIN_PRICE", message: `${l.description} is below the lowest price the owner allows` });
  }

  const listedKobo = lines.reduce((sum, l) => sum + (l.listUnitKobo ?? l.unitPriceKobo) * l.quantity, 0);
  const chargedKobo = lines.reduce((sum, l) => sum + l.unitPriceKobo * l.quantity, 0) - discountKobo;
  const givenKobo = Math.max(0, listedKobo - chargedKobo);
  // listed × bps / 10000, rounded down. BigInt so large invoices can't overflow.
  const allowedKobo = Number((BigInt(listedKobo) * BigInt(maxDiscountBps)) / 10_000n);
  if (givenKobo > allowedKobo) {
    breaches.push({
      kind: "DISCOUNT",
      message:
        maxDiscountBps === 0
          ? `Discount of ${naira(givenKobo)} needs approval`
          : `Discount of ${naira(givenKobo)} is over your limit of ${maxDiscountBps / 100}% (${naira(allowedKobo)})`,
      givenKobo,
      allowedKobo,
    });
  }
  return breaches;
};

module.exports = { saleLimitBreaches, creditBreach };
