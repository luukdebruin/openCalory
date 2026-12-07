"use client";

import React from 'react';
import { Plus } from 'lucide-react';
import type { SearchableEntry } from '@/lib/foods/search-history';
import { foodEmoji } from './food-emoji';
import { entryKey, entryName } from './food-search-utils';

export interface FoodFavoritesStripProps {
  entries: SearchableEntry[];
  onSelect: (entry: SearchableEntry) => void;
  onAdd: (entry: SearchableEntry) => void;
}

export const FoodFavoritesStrip = React.memo(function FoodFavoritesStrip({
  entries,
  onSelect,
  onAdd,
}: FoodFavoritesStripProps) {
  if (entries.length === 0) {
    return null;
  }

  return (
    <ul aria-label="Favorite foods" className="flex gap-2 overflow-x-auto overscroll-x-contain snap-x -mx-1 px-1 pt-3 pb-2">
      {entries.map((entry) => {
        const name = entryName(entry);
        return (
          <li key={entryKey(entry)} className="relative shrink-0 w-[84px] snap-start">
            <button
              type="button"
              onClick={() => onSelect(entry)}
              className="tactile-press w-full flex flex-col items-center gap-1.5"
            >
              <span aria-hidden="true" className="w-16 h-16 flex items-center justify-center text-[44px] leading-none">
                {foodEmoji(name)}
              </span>
              <span className="w-full truncate text-center text-[13px] text-foreground">{name}</span>
            </button>
            <button
              type="button"
              onClick={() => onAdd(entry)}
              aria-label={`Add ${name} from favorites`}
              className="tactile-press absolute top-9 right-1 w-7 h-7 rounded-full after:absolute after:-inset-2 after:content-[''] bg-accent text-foreground border-2 border-surface-elevated flex items-center justify-center"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
});
