import { expect, it } from 'vitest';
import { lineFromQuickAdd } from './foodBasket';
import { batchMessage, deliveredMessage, scanInboxItems } from './foodScanSummary';
import type { FoodScanDraft } from './foodScans';

const draft = (id: string, change: Partial<FoodScanDraft>): FoodScanDraft => ({
  version: 1, id, date: '2026-12-17', mode: 'photo', description: '', imageBase64: null, status: 'submitted', ...change,
});

it('lists what needs a person first, running scans once, and never an open unsent form', () => {
  const items = scanInboxItems([
    { draft: draft('a', {}), parked: true },
    { draft: draft('b', {}), parked: false },
    { draft: draft('c', { status: 'captured' }), parked: false },
    { draft: draft('d', { status: 'captured' }), parked: true },
    { draft: draft('e', { status: 'failed', error: 'Too dark.' }), parked: true },
    { draft: draft('f', { status: 'review', mode: 'label' }), parked: false },
    // A finished meal is about to join a batch, so it has no card of its own.
    { draft: draft('g', { status: 'review' }), parked: false },
  ], [{ date: '2026-12-17', lines: [lineFromQuickAdd({ calories: 200, name: 'Rice' }), lineFromQuickAdd({ calories: 80, name: 'Egg' })] }]);
  expect(items.map(item => item.kind)).toEqual(['failed', 'label', 'batch', 'waiting', 'running']);
  expect(items[0]).toMatchObject({ message: 'Too dark.' });
  expect(items[2]).toMatchObject({ count: 2, calories: 280 });
  expect(items[4]).toMatchObject({ count: 2 });
});

it('names one food, counts several, and shortens a long batch', () => {
  expect(deliveredMessage([{ name: 'Rice', calories: 200 }], 'kcal')).toBe('Rice added to your batch · 200 kcal');
  expect(deliveredMessage([{ name: 'Rice', calories: 200 }, { name: 'Egg', calories: 80 }], 'kcal')).toBe('2 foods added to your batch · 280 kcal');
  expect(batchMessage({ names: ['A', 'B', 'C', 'D', 'E'], calories: 500 }, 'kcal')).toBe('A, B, C and 2 more · 500 kcal');
});
