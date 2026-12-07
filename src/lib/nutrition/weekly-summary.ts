import { aggregateDailySummary } from '@/lib/nutrition/daily-summary';
import type { FoodLogEntry, Micronutrients, UserGoals } from '@/types/nutrition';

function scaleMicros(micros: Micronutrients | undefined, factor: number): Record<string, number> {
  const scaled: Record<string, number> = {};
  if (!micros) {
    return scaled;
  }

  for (const [key, value] of Object.entries(micros)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      scaled[key] = value * factor;
    }
  }

  return scaled;
}

function scaleEntry(entry: FoodLogEntry, factor: number): FoodLogEntry {
  const snap = entry.nutritionSnapshot;

  return {
    ...entry,
    nutritionSnapshot: {
      calories: (snap?.calories ?? 0) * factor,
      protein: (snap?.protein ?? 0) * factor,
      carbs: (snap?.carbs ?? 0) * factor,
      fat: (snap?.fat ?? 0) * factor,
      fiber: (snap?.fiber ?? 0) * factor,
      micros: scaleMicros(snap?.micros, factor),
    },
  };
}

/** Averages logs over the days that have entries, e.g. 3 logged days -> each entry scaled by 1/3. */
export function computeRollingWeeklySummary(logs: FoodLogEntry[], goals: UserGoals) {
  const loggedDays = new Set(logs.map((l) => l.date)).size;
  if (loggedDays <= 1) {
    return aggregateDailySummary(logs, goals);
  }

  const factor = 1 / loggedDays;
  return aggregateDailySummary(logs.map((l) => scaleEntry(l, factor)), goals);
}
