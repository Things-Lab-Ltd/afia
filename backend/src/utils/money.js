// "₦4,500" or "₦4,500.50" from kobo. Used in activity summaries.
const naira = (kobo) => {
  if (kobo == null) return "—";
  const n = Number(kobo) / 100;
  return `₦${n.toLocaleString("en-NG", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
};

// Kobo as a decimal naira string, the way Bachs takes money: 1050050 -> "10500.50".
const nairaString = (kobo) => {
  const k = BigInt(kobo);
  if (k < 0n) throw new Error("negative amount");
  return `${k / 100n}.${String(k % 100n).padStart(2, "0")}`;
};

// A decimal naira string back to kobo, exactly (no floating point): "10500.5" -> 1050050.
const koboFromNaira = (value) => {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value ?? "").trim());
  if (!m) throw new Error(`not a naira amount: ${value}`);
  return Number(BigInt(m[1]) * 100n + BigInt((m[2] ?? "0").padEnd(2, "0")));
};

module.exports = { naira, nairaString, koboFromNaira };
