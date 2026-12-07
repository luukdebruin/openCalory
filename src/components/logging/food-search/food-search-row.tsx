"use client";

import React, { useMemo } from 'react';
import { Plus } from 'lucide-react';
import type { SearchableEntry } from '@/lib/foods/search-history';
import { foodEmoji } from './food-emoji';
import { entryName, formatMacro, resolveDefaultServing } from './food-search-utils';

export interface FoodSearchRowProps {
  entry: SearchableEntry;
  isHighlighted: boolean;
  onSelect: (entry: SearchableEntry) => void;
  onAdd: (entry: SearchableEntry) => void;
}

export const FoodSearchRow = React.memo(function FoodSearchRow({
  entry,
  isHighlighted,
  onSelect,
  onAdd,
}: FoodSearchRowProps) {
  const name = entryName(entry);
  const brand = entry.kind === 'recipe' ? 'Recipe' : entry.food.brand;
  const serving = useMemo(() => resolveDefaultServing(entry), [entry]);

  return (
    <div
      data-highlighted={isHighlighted ? 'true' : undefined}
      className={`food-search-row relative flex items-center gap-3 pl-1 rounded-xl cursor-pointer transition-colors ${
        isHighlighted ? 'bg-accent' : 'hover:bg-surface-sub/60'
      }`}
    >
      <span aria-hidden="true" className="w-11 shrink-0 text-center text-[30px] leading-none">
        {foodEmoji(name)}
      </span>

      <div className="flex-1 min-w-0 flex items-center gap-3 py-3 border-b border-border">
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-medium text-foreground">
            <button
              type="button"
              onClick={() => onSelect(entry)}
              className="block w-full text-left truncate after:absolute after:inset-0 after:content-['']"
            >
              {name}
            </button>
          </p>
          <p className="text-[13px] text-foreground/85 tabular-nums">
            {serving.calories} Cal &bull; {formatMacro(serving.protein)}P &bull; {formatMacro(serving.fat)}F &bull;{' '}
            {formatMacro(serving.carbs)}C
          </p>
          <p className="text-[13px] text-muted-foreground truncate">
            {brand ? `${brand} • ${serving.label}` : serving.label}
          </p>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAdd(entry);
          }}
          aria-label={`Add ${name}`}
          className="touch-target tactile-press z-10 mr-1 w-9 h-9 shrink-0 rounded-full bg-surface-sub text-foreground flex items-center justify-center hover:bg-accent"
        >
          <Plus className="w-4.5 h-4.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
});
