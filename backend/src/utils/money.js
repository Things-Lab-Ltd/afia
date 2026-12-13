// "₦4,500" or "₦4,500.50" from kobo. Used in activity summaries.
const naira = (kobo) => {
  if (kobo == null) return "—";
  const n = Number(kobo) / 100;
  return `₦${n.toLocaleString("en-NG", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
};

module.exports = { naira };
