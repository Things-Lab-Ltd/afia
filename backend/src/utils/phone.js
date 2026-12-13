// Normalises Nigerian mobile numbers to E.164 (+234XXXXXXXXXX).
// Accepts 08031234567, 8031234567, 2348031234567, +234 803 123 4567.
const normalizeNigerianPhone = (input) => {
  if (typeof input !== "string") return null;
  const digits = input.replace(/[\s\-()]/g, "").replace(/^\+/, "");

  let national;
  if (/^234\d{10}$/.test(digits)) national = digits.slice(3);
  else if (/^0\d{10}$/.test(digits)) national = digits.slice(1);
  else if (/^\d{10}$/.test(digits)) national = digits;
  else return null;

  // Nigerian mobile numbers start with 7, 8 or 9 after the leading zero.
  if (!/^[789][01]\d{8}$/.test(national)) return null;
  return `+234${national}`;
};

module.exports = { normalizeNigerianPhone };
