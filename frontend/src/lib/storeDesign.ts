// Look of each storefront option. The server only stores the names; this is what they mean.
import type { StoreAccent, StoreFont, StoreLayout, StoreSectionType, StoreTheme } from "./types";

type Palette = { bg: string; surface: string; text: string; muted: string; line: string; radius: string; dark?: boolean; filledHeader?: boolean };

export const THEMES: Record<StoreTheme, Palette & { label: string }> = {
  market: { label: "Market", bg: "#f7f6f2", surface: "#ffffff", text: "#17150f", muted: "#78716c", line: "#e7e5e4", radius: "24px" },
  clean: { label: "Clean", bg: "#ffffff", surface: "#f5f5f4", text: "#111111", muted: "#6b7280", line: "#e5e7eb", radius: "12px" },
  bold: { label: "Bold", bg: "#ffffff", surface: "#f7f6f2", text: "#17150f", muted: "#57534e", line: "#e7e5e4", radius: "16px", filledHeader: true },
  soft: { label: "Soft", bg: "#fff7ed", surface: "#ffffff", text: "#292524", muted: "#8a7f76", line: "#f3e8dc", radius: "32px" },
  night: { label: "Night", bg: "#0c0a09", surface: "#1c1917", text: "#fafaf9", muted: "#a8a29e", line: "#292524", radius: "20px", dark: true },
};

// Colour plus the text colour that reads on it (checked for contrast by eye and WCAG AA for buttons).
export const ACCENTS: Record<StoreAccent, { label: string; color: string; ink: string }> = {
  green: { label: "Green", color: "#0f6647", ink: "#ffffff" },
  marigold: { label: "Marigold", color: "#f59e0b", ink: "#17150f" },
  red: { label: "Red", color: "#b91c1c", ink: "#ffffff" },
  blue: { label: "Blue", color: "#1d4ed8", ink: "#ffffff" },
  purple: { label: "Purple", color: "#6d28d9", ink: "#ffffff" },
  pink: { label: "Pink", color: "#be185d", ink: "#ffffff" },
  teal: { label: "Teal", color: "#0f766e", ink: "#ffffff" },
  brown: { label: "Brown", color: "#92400e", ink: "#ffffff" },
  black: { label: "Black", color: "#17150f", ink: "#ffffff" },
};

// Headings only. System fonts (no download) except "modern", which the app already loads: stores
// open fast on slow, costly data.
export const FONTS: Record<StoreFont, { label: string; family: string; weight: number; upper?: boolean }> = {
  modern: { label: "Modern", family: "var(--font-display), system-ui, sans-serif", weight: 700 },
  classic: { label: "Classic", family: "Georgia, 'Times New Roman', serif", weight: 700 },
  friendly: { label: "Friendly", family: "ui-rounded, 'SF Pro Rounded', 'Nunito', var(--font-sans), sans-serif", weight: 800 },
  strong: { label: "Strong", family: "var(--font-sans), system-ui, sans-serif", weight: 800, upper: true },
};

export const LAYOUTS: Record<StoreLayout, { label: string; hint: string }> = {
  grid: { label: "Grid", hint: "Square photos, 2 to 4 across" },
  boutique: { label: "Boutique", hint: "Big tall photos, for fashion" },
  catalog: { label: "Catalog", hint: "A list, for many items" },
  menu: { label: "Food menu", hint: "Names and prices, small photos" },
};

export const SECTION_LABELS: Record<StoreSectionType, { label: string; hint: string }> = {
  announcement: { label: "Announcement bar", hint: "A line at the very top" },
  featured: { label: "Featured", hint: "Up to 8 products you pick" },
  bundles: { label: "Bundles", hint: "Shown when you have bundles (Promotions)" },
  collections: { label: "Categories", hint: "Buttons to filter products" },
  products: { label: "All products", hint: "Always shown" },
  about: { label: "About", hint: "Your story" },
  delivery: { label: "Delivery info", hint: "Where you deliver and how" },
  location: { label: "Location", hint: "Map and directions" },
  hours: { label: "Opening hours", hint: "From your shop details" },
  socials: { label: "Instagram, TikTok, Facebook", hint: "Links to your pages" },
};

// CSS variables the storefront reads. Black accent on the night theme becomes white so it shows.
export const designVars = (theme: StoreTheme, accent: StoreAccent, font: StoreFont): React.CSSProperties => {
  const t = THEMES[theme];
  let a = ACCENTS[accent];
  if (t.dark && accent === "black") a = { ...a, color: "#fafaf9", ink: "#17150f" };
  const f = FONTS[font];
  return {
    "--st-bg": t.bg,
    "--st-surface": t.surface,
    "--st-text": t.text,
    "--st-muted": t.muted,
    "--st-line": t.line,
    "--st-radius": t.radius,
    "--st-accent": a.color,
    "--st-accent-ink": a.ink,
    "--st-head": f.family,
    "--st-head-weight": String(f.weight),
    "--st-head-case": f.upper ? "uppercase" : "none",
    colorScheme: t.dark ? "dark" : "light",
  } as React.CSSProperties;
};

const SOCIAL_BASE = { instagram: "https://instagram.com/", tiktok: "https://www.tiktok.com/@", facebook: "https://facebook.com/" } as const;
// Handles are checked on the server (letters, numbers, . and _), so the link can't go elsewhere.
export const socialUrl = (kind: keyof typeof SOCIAL_BASE, handle: string) => `${SOCIAL_BASE[kind]}${encodeURIComponent(handle)}`;
