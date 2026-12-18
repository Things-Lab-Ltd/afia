// Usernames that would pass as Afia itself (gaafia.ng). Any name with "gaafia" or "gafia" in it,
// and "afia" next to an official-sounding word (afia-support, officialafia). "Afia" alone in a
// longer name stays allowed: it's a common first name (afias-kitchen, afia-beauty).
const OFFICIAL = new Set(
  "official support help helpdesk admin team staff care customercare service services hq ng app pay verify verified info contact".split(" ")
);

const looksLikeAfia = (name) => {
  const flat = String(name).toLowerCase().replace(/-/g, "");
  if (flat.includes("gaafia") || flat.includes("gafia")) return true;
  if (flat === "afia" || flat === "afiang") return true;
  const parts = String(name).toLowerCase().split("-");
  if (parts.includes("afia") && parts.some((p) => OFFICIAL.has(p))) return true;
  if (flat.startsWith("afia") && OFFICIAL.has(flat.slice(4))) return true;
  if (flat.endsWith("afia") && OFFICIAL.has(flat.slice(0, -4))) return true;
  return false;
};

module.exports = { looksLikeAfia };
