import {
  formatPortionUnit,
  getServingOptionsForFood,
  scaleFoodByOption,
} from '@/lib/nutrition/scaling';
import { recipeToFoodItem, type SearchableEntry } from '@/lib/foods/search-history';
import { round1 } from '@/lib/nutrition/rounding';
import type { FoodItem, FoodServingOption } from '@/types/nutrition';

const COUNTABLE_UNIT_PRIORITY = [
  'large',
  'pc',
  'piece',
  'medium',
  'slice',
  'fillet',
  'breast',
  'thigh',
  'patty',
  'pack',
  'can',
  'bottle',
  'bar',
  'scoop',
  'order',
  'serving',
  'bowl',
  'cup',
];

export function resolveDefaultFoodSelection(
  food: FoodItem,
  lastAmount?: number,
  lastUnit?: string
): { option: FoodServingOption | undefined; amount: number; unit: string } {
  const options = getServingOptionsForFood(food);

  if (
    typeof lastAmount === 'number' &&
    Number.isFinite(lastAmount) &&
    lastAmount > 0 &&
    typeof lastUnit === 'string' &&
    lastUnit.trim().length > 0
  ) {
    const normLastUnit = formatPortionUnit(1, lastUnit).toLowerCase();
    const matchedOpt = options.find(
      (o) =>
        o.unit.toLowerCase() === lastUnit.trim().toLowerCase() ||
        formatPortionUnit(1, o.unit).toLowerCase() === normLastUnit
    );
    if (matchedOpt) {
      return {
        option: matchedOpt,
        amount: lastAmount,
        unit: formatPortionUnit(lastAmount, matchedOpt.unit),
      };
    }
  }

  const pickBestHouseholdOption = (): FoodServingOption | undefined => {
    for (const unitKey of COUNTABLE_UNIT_PRIORITY) {
      const found = options.find((o) => o.unit.toLowerCase() === unitKey);
      if (found) return found;
    }
    return options.find(
      (o) => o.unit !== 'g' && o.unit !== 'ml' && o.unit !== 'oz' && o.unit !== 'fl oz'
    );
  };

  const preferred =
    food.servingUnit !== 'g' && food.servingUnit !== 'ml'
      ? options.find((o) => o.unit === food.servingUnit) ??
        pickBestHouseholdOption() ??
        options[0]
      : pickBestHouseholdOption() ?? options[0];

  const initialAmount =
    preferred?.defaultAmount ??
    (preferred?.unit === 'g' || preferred?.unit === 'ml'
      ? food.servingSize || 100
      : food.servingSize || 1);
  const initialUnit = formatPortionUnit(
    initialAmount,
    preferred?.unit || food.servingUnit || 'g'
  );

  return {
    option: preferred,
    amount: initialAmount,
    unit: initialUnit,
  };
}

const MASS_UNITS = new Set(['g', 'ml']);
const ONE_DECIMAL_BELOW = 10;

export interface DefaultServing {
  food: FoodItem;
  option: FoodServingOption | undefined;
  amount: number;
  unit: string;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  label: string;
}

export function entryKey(entry: SearchableEntry): string {
  return entry.kind === 'recipe' ? `recipe:${entry.recipe.id}` : `food:${entry.food.id}`;
}

export function entryName(entry: SearchableEntry): string {
  return entry.kind === 'recipe' ? entry.recipe.name : entry.food.name;
}

/** 33.4 -> "33", 4.84 -> "4.8", 0.04 -> "0" */
export function formatMacro(value: number): string {
  if (value >= ONE_DECIMAL_BELOW) {
    return String(Math.round(value));
  }
  return String(round1(value));
}

/** The portion a one-tap add logs: last-used portion, else the food's natural serving. */
export function resolveDefaultServing(entry: SearchableEntry): DefaultServing {
  const food = entry.kind === 'recipe' ? recipeToFoodItem(entry.recipe) : entry.food;
  const { option, amount, unit } = resolveDefaultFoodSelection(food, entry.lastAmount, entry.lastUnit);
  const { macros } = scaleFoodByOption(food, amount, option);

  const showsGrams = option && !MASS_UNITS.has(option.unit) && option.grams > 0;
  const label = showsGrams
    ? `${amount} ${unit} (${Math.round(amount * option.grams)} g)`
    : `${amount} ${unit}`;

  return {
    food,
    option,
    amount,
    unit,
    calories: Math.round(macros.calories),
    protein: macros.protein,
    fat: macros.fat,
    carbs: macros.carbs,
    label,
  };
}
