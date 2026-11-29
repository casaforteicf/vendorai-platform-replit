import React from "react";

export type FavoriteItem = {
  id: string;
  name: string;
  category: string;
};

type FavoritesPanelProps = {
  items: FavoriteItem[];
  onSelect?: (item: FavoriteItem) => void;
};

export function FavoritesPanel({ items, onSelect }: FavoritesPanelProps) {
  if (!items.length) {
    return (
      <div className="rounded-3xl border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
        Nenhum favorito ainda.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelect?.(item)}
          className="w-full rounded-2xl border border-border bg-card p-3 text-left transition hover:border-violet-200 hover:bg-violet-50"
        >
          <p className="text-sm font-semibold text-foreground">{item.name}</p>
          <p className="mt-1 text-xs text-muted-foreground">{item.category}</p>
        </button>
      ))}
    </div>
  );
}
