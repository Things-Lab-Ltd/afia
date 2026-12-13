"use client";

import { useCategories } from "@/lib/useCategories";
import { Select } from "@/components/ui/Field";

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  parentsOnly?: boolean;
}

export default function CategorySelect({ id, value, onChange, parentsOnly }: Props) {
  const categories = useCategories();
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose a category</option>
      {categories.map((c) =>
        parentsOnly ? (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ) : (
          <optgroup key={c.id} label={c.name}>
            <option value={c.id}>{c.name} (general)</option>
            {c.children.map((child) => (
              <option key={child.id} value={child.id}>
                {child.name}
              </option>
            ))}
          </optgroup>
        )
      )}
    </Select>
  );
}
