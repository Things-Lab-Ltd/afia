"use client";

import { useEffect, useState } from "react";
import { api } from "./api";
import type { Category } from "./types";

export function useCategories() {
  const [categories, setCategories] = useState<Category[]>([]);
  useEffect(() => {
    api<{ categories: Category[] }>("/api/categories")
      .then((d) => setCategories(d.categories))
      .catch(() => {});
  }, []);
  return categories;
}
