const { z } = require("zod");

// Storefront design: pick-lists only (themes, never seller HTML/CSS), so every store stays fast,
// readable and safe. Adding an option later is just adding it to a list; old designs keep working.
const THEMES = ["market", "clean", "bold", "soft", "night"];
const ACCENTS = ["green", "marigold", "red", "blue", "purple", "pink", "teal", "brown", "black"];
const FONTS = ["modern", "classic", "friendly", "strong"];
const LAYOUTS = ["grid", "boutique", "catalog", "menu"];
const SECTIONS = ["announcement", "featured", "bundles", "collections", "products", "about", "delivery", "location", "hours", "socials"];
// Only meaningful for a shop people can walk into.
const PHYSICAL_ONLY = new Set(["location", "hours"]);
const MAX_FEATURED = 8;

const text = (max) => z.string().trim().max(max).transform((s) => s.replace(/\s+\n/g, "\n"));
// Handles only (never URLs): the link is built by us, so it can't point anywhere else.
const handle = z
  .string()
  .trim()
  .transform((s) => s.replace(/^@/, ""))
  .refine((s) => s === "" || /^[A-Za-z0-9._]{1,30}$/.test(s), "Use just the handle, like mamaonyinye");
const productId = z.uuid();

const designSchema = z
  .object({
    theme: z.enum(THEMES),
    accent: z.enum(ACCENTS),
    font: z.enum(FONTS),
    layout: z.enum(LAYOUTS),
    sections: z
      .array(z.object({ type: z.enum(SECTIONS), visible: z.boolean() }))
      .max(SECTIONS.length)
      .refine((list) => new Set(list.map((s) => s.type)).size === list.length, "Each section can appear once"),
    announcement: z.object({ text: text(140) }),
    featured: z.object({ title: text(40), productIds: z.array(productId).max(MAX_FEATURED) }),
    about: z.object({ text: text(1500) }),
    delivery: z.object({ text: text(800) }),
    socials: z.object({ instagram: handle, tiktok: handle, facebook: handle }),
  })
  .strict();

const DEFAULT_DESIGN = Object.freeze({
  theme: "market",
  accent: "green",
  font: "modern",
  layout: "grid",
  sections: [
    { type: "announcement", visible: false },
    { type: "featured", visible: false },
    // Shown only when the shop has bundles.
    { type: "bundles", visible: true },
    { type: "collections", visible: true },
    { type: "products", visible: true },
    { type: "about", visible: true },
    { type: "delivery", visible: false },
    { type: "location", visible: true },
    { type: "hours", visible: true },
    { type: "socials", visible: false },
  ],
  announcement: { text: "" },
  featured: { title: "Featured", productIds: [] },
  about: { text: "" },
  delivery: { text: "" },
  socials: { instagram: "", tiktok: "", facebook: "" },
});

// Whatever is stored (possibly from an older version), always a complete, valid design.
// Sections the stored list doesn't mention (added in a later version) go in at their default place.
const normalizeDesign = (stored, shopType) => {
  const base = structuredClone(DEFAULT_DESIGN);
  const src = stored && typeof stored === "object" ? stored : {};
  for (const key of ["theme", "accent", "font", "layout"]) {
    if (designSchema.shape[key].safeParse(src[key]).success) base[key] = src[key];
  }
  for (const key of ["announcement", "featured", "about", "delivery", "socials"]) {
    const merged = { ...base[key], ...(src[key] && typeof src[key] === "object" ? src[key] : {}) };
    const parsed = designSchema.shape[key].safeParse(merged);
    if (parsed.success) base[key] = parsed.data;
  }
  const parsedSections = designSchema.shape.sections.safeParse(src.sections);
  if (parsedSections.success) {
    const seen = new Set(parsedSections.data.map((s) => s.type));
    const list = [...parsedSections.data];
    DEFAULT_DESIGN.sections.forEach((s, i) => {
      if (!seen.has(s.type)) list.splice(Math.min(i, list.length), 0, { ...s });
    });
    base.sections = list;
  }
  // "products" is the store; it can move but never be hidden.
  base.sections = base.sections.map((s) => (s.type === "products" ? { ...s, visible: true } : s));
  if (shopType !== "PHYSICAL") base.sections = base.sections.filter((s) => !PHYSICAL_ONLY.has(s.type));
  return base;
};

module.exports = { THEMES, ACCENTS, FONTS, LAYOUTS, SECTIONS, MAX_FEATURED, designSchema, DEFAULT_DESIGN, normalizeDesign };
