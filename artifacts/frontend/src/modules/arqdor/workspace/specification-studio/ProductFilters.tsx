import React from "react";
import { categories } from "./specificationData";
import type { SpecCategory } from "./specificationTypes";

type ProductFiltersProps = {
  category: SpecCategory;
  setCategory: (category: SpecCategory) => void;
};

export function ProductFilters({ category, setCategory }: ProductFiltersProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {categories.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => setCategory(item.id)}
          className={[
            "rounded-2xl px-4 py-2 text-sm font-semibold transition",
            category === item.id ? "bg-muted text-white" : "bg-muted/40 text-muted-foreground hover:bg-violet-50 hover:text-violet-700",
          ].join(" ")}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
