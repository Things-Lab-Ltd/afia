import { createElement } from "react";
import { Baby, BookOpen, BrickWall, Car, Shirt, ShoppingBasket, Smartphone, Sofa, Sparkles, Sprout, Store } from "lucide-react";

// Icon per top-level category slug (see backend/prisma/seed.js). Children use their parent's icon.
const ICONS: Record<string, typeof Store> = {
  fashion: Shirt,
  "phones-and-electronics": Smartphone,
  "home-and-furniture": Sofa,
  "building-materials": BrickWall,
  "food-and-groceries": ShoppingBasket,
  "health-and-beauty": Sparkles,
  auto: Car,
  "office-and-school": BookOpen,
  "baby-and-kids": Baby,
  agriculture: Sprout,
};

export const categoryIcon = (slug?: string | null) => {
  if (!slug) return Store;
  const parent = Object.keys(ICONS).find((k) => slug === k || slug.startsWith(`${k}-`));
  return parent ? ICONS[parent] : Store;
};

// Short chip labels; the full names are long for a map overlay.
export const SHORT_NAMES: Record<string, string> = {
  "phones-and-electronics": "Phones & gadgets",
  "home-and-furniture": "Furniture",
  "building-materials": "Building",
  "food-and-groceries": "Groceries",
  "health-and-beauty": "Beauty",
  "office-and-school": "Office & school",
  "baby-and-kids": "Kids",
};

export function CategoryIcon({ slug, className }: { slug?: string | null; className?: string }) {
  return createElement(categoryIcon(slug), { className, "aria-hidden": true });
}
