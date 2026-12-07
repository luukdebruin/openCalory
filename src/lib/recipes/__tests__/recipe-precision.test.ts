import { describe, expect, it } from 'vitest';
import { computeRecipeNutrition } from '@/lib/recipes/recipe-builder';
import type { CustomRecipeIngredient } from '@/types/nutrition';

const SAUCE_SERVINGS = 16;

const sauceIngredient: CustomRecipeIngredient = {
  foodId: 'staple:tahini',
  name: 'Tahini',
  amount: 100,
  unit: 'g',
  gramWeight: 100,
  nutritionSnapshot: { calories: 595, protein: 6, carbs: 21, fat: 10, fiber: 3, micros: {} },
};

describe('computeRecipeNutrition precision', () => {
  it('keeps small per-serving macros instead of rounding them to zero', () => {
    const { nutrientsPerBasis } = computeRecipeNutrition({
      ingredients: [sauceIngredient],
      basis: 'perServing',
      defaultServings: SAUCE_SERVINGS,
    });

    expect(nutrientsPerBasis.protein).toBe(0.38);
    expect(nutrientsPerBasis.fiber).toBe(0.19);
    expect(nutrientsPerBasis.calories).toBe(37.19);
  });

  it('sums back to the recipe totals within rounding tolerance', () => {
    const { nutrientsPerBasis, totals } = computeRecipeNutrition({
      ingredients: [sauceIngredient],
      basis: 'perServing',
      defaultServings: SAUCE_SERVINGS,
    });

    expect(nutrientsPerBasis.fat * SAUCE_SERVINGS).toBeCloseTo(totals.macros.fat, 0);
    expect(nutrientsPerBasis.protein * SAUCE_SERVINGS).toBeCloseTo(totals.macros.protein, 0);
  });
});
