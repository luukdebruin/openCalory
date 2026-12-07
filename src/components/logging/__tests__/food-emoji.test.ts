import { describe, expect, test } from 'vitest';
import { foodEmoji } from '../food-search/food-emoji';

describe('foodEmoji', () => {
  test('matches keywords case-insensitively', () => {
    expect(foodEmoji('Chicken breast, raw')).toBe('🍗');
    expect(foodEmoji('Brown RICE, cooked')).toBe('🍚');
  });

  test('prefers specific multi-word keywords over generic ones', () => {
    expect(foodEmoji('Peanut butter, smooth')).toBe('🥜');
    expect(foodEmoji('Sweet potato, baked')).toBe('🍠');
  });

  test('only matches at word starts', () => {
    expect(foodEmoji('Dark chocolate')).toBe('🍫');
    expect(foodEmoji('Goat cheese')).toBe('🧀');
  });

  test('falls back to a plate for unknown foods', () => {
    expect(foodEmoji('Xylophone stew')).toBe('🍽️');
  });
});
