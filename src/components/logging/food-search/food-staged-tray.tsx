"use client";

import React from 'react';
import { X } from 'lucide-react';
import type { FoodLogEntry } from '@/types/nutrition';
import { foodEmoji } from './food-emoji';

const MASS_UNITS = new Set(['g', 'ml']);

export interface FoodStagedTrayProps {
  stagedEntries: FoodLogEntry[];
  totalStagedCalories: number;
  isLogging: boolean;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
  onLogAll: () => void;
}

function formatAmount(item: FoodLogEntry): string {
  return MASS_UNITS.has(item.unit) ? `${item.amount}${item.unit}` : `${item.amount} ${item.unit}`;
}

export const FoodStagedTray = React.memo(function FoodStagedTray({
  stagedEntries,
  totalStagedCalories,
  isLogging,
  onRemoveItem,
  onClearAll,
  onLogAll,
}: FoodStagedTrayProps) {
  if (stagedEntries.length === 0) {
    return null;
  }

  return (
    <div data-testid="multi-add-tray" className="shrink-0 pt-2 pb-3 border-b border-border">
      <ul className="max-h-48 overflow-y-auto">
        {stagedEntries.map((item) => (
          <li key={item.id} className="flex items-center gap-3 py-1.5">
            <span aria-hidden="true" className="w-8 text-center text-2xl leading-none">
              {foodEmoji(item.name)}
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm text-foreground truncate">{item.name}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {formatAmount(item)} &bull; {Math.round(Number(item.nutritionSnapshot.calories) || 0)} Cal
              </p>
            </div>
            <button
              type="button"
              onClick={() => onRemoveItem(item.id)}
              aria-label={`Remove staged ${item.name}`}
              className="touch-target tactile-press w-8 h-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-surface-sub"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground tabular-nums">
          {stagedEntries.length} {stagedEntries.length === 1 ? 'item' : 'items'} &middot; {totalStagedCalories} kcal
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onClearAll}
            aria-label="Clear staged items"
            className="tactile-press px-3 py-1.5 rounded-full text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={onLogAll}
            disabled={isLogging}
            className="tactile-press px-4 py-1.5 rounded-full bg-foreground text-background text-xs font-semibold disabled:opacity-50"
          >
            Log All
          </button>
        </div>
      </div>
    </div>
  );
});
