import { expect, it } from 'vitest';
import { amountText } from './typedAmounts';

it('shows typed text exactly while it is the stored value, and the rounded form once something else changes it', () => {
  const typed = { text: '12.34', value: 12.34 };
  expect(amountText(typed, 12.34, 12.3)).toBe('12.34');
  // Rescaling the portion replaced the typed value.
  expect(amountText(typed, 24.68, 24.7)).toBe(24.7);
  expect(amountText(undefined, 391.111111114, 391.1)).toBe(391.1);
});

it('keeps a cleared field empty whether the stored value is unknown or not a number', () => {
  expect(amountText({ text: '', value: null }, null, '')).toBe('');
  expect(amountText({ text: '', value: NaN }, NaN, '')).toBe('');
  // Clearing a quantity stores 0 until a number is typed; the field must not print that 0.
  expect(amountText({ text: '', value: 0 }, 0, 0)).toBe('');
});
