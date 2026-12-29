import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FoodDaySummary, type DayTargets } from './FoodDaySummary';
import type { Entry } from '../types';

describe('FoodDaySummary', () => {
  const baseTargets: DayTargets = {
    calories: 2000,
    protein: 150,
    carbs: 200,
    fat: 65,
  };

  const makeEntry = (date: string, calories: number, protein: number, carbs: number, fat: number, fiber: number | null = null): Entry => ({
    id: '1',
    revision: 1,
    deleted: false,
    name: 'Meal',
    calories,
    protein,
    carbs,
    fat,
    fiber,
    source: 'test',
    date,
    quantity: 1,
    unit: 'serving',
  });

  it('renders target and remaining calories when check-in is not due', () => {
    const html = renderToStaticMarkup(createElement(FoodDaySummary, {
      title: 'Wednesday, Oct 28',
      statusText: 'Still logging',
      entries: [makeEntry('2026-10-28', 300, 20, 2, 22)],
      day: undefined,
      count: 1,
      fasting: false,
      total: 300,
      targets: baseTargets,
      energyUnit: 'kcal',
      isPastDay: false,
      checkInDue: false,
      date: '2026-10-28',
      currentDate: '2026-10-28',
    }));

    expect(html).toContain('of 2,000');
    expect(html).toContain('1,700 left');
    expect(html).toContain('aria-label="Calories logged against target"');
    expect(html).not.toContain('Target appears after your check-in');
  });

  it('hides calorie target and shows notice when check-in is due on today or future', () => {
    const html = renderToStaticMarkup(createElement(FoodDaySummary, {
      title: 'Wednesday, Oct 28',
      statusText: 'Still logging',
      entries: [makeEntry('2026-10-28', 300, 20, 2, 22)],
      day: undefined,
      count: 1,
      fasting: false,
      total: 300,
      targets: baseTargets,
      energyUnit: 'kcal',
      isPastDay: false,
      checkInDue: true,
      date: '2026-10-28',
      currentDate: '2026-10-28',
    }));

    expect(html).toContain('Target appears after your check-in');
    expect(html).not.toContain('of 2,000');
    expect(html).not.toContain('1,700 left');
    expect(html).not.toContain('aria-label="Calories logged against target"');
    // Macro targets still remain visible
    expect(html).toContain('/ 150 g');
    expect(html).toContain('/ 200 g');
    expect(html).toContain('/ 65 g');
  });

  it('reads zero before the first food of today, and stays unknown when entries may be missing', () => {
    const empty = {
      title: 'Wednesday, Oct 28', statusText: 'Still logging', entries: [], day: undefined, count: 0, fasting: false, total: 0,
      targets: baseTargets, energyUnit: 'kcal' as const, date: '2026-10-28', currentDate: '2026-10-28',
    };
    const known = renderToStaticMarkup(createElement(FoodDaySummary, { ...empty, startsAtZero: true }));
    expect(known).toContain('>0 <span class="unit">kcal</span>');
    expect(known).toContain('of 2,000');
    expect(known).not.toContain('—');
    expect(known).not.toContain('left');
    expect(renderToStaticMarkup(createElement(FoodDaySummary, empty))).toContain('— <span class="unit">kcal</span>');
  });

  it('keeps normal calorie targets on past days even when check-in is due', () => {
    const html = renderToStaticMarkup(createElement(FoodDaySummary, {
      title: 'Tuesday, Oct 27',
      statusText: 'Complete',
      entries: [makeEntry('2026-10-27', 1800, 140, 180, 60)],
      day: undefined,
      count: 1,
      fasting: false,
      total: 1800,
      targets: baseTargets,
      energyUnit: 'kcal',
      isPastDay: true,
      checkInDue: true,
      date: '2026-10-27',
      currentDate: '2026-10-28',
    }));

    expect(html).toContain('of 2,000');
    expect(html).toContain('200 left');
    expect(html).toContain('10 g left');
    expect(html).toContain('aria-label="Calories logged against target"');
    expect(html).not.toContain('Target appears after your check-in');
  });

  it('shows daily fiber total only when entries carry fiber without partial markers', () => {
    const withFiber = renderToStaticMarkup(createElement(FoodDaySummary, {
      title: 'Tuesday, Oct 27',
      statusText: 'Complete',
      entries: [
        makeEntry('2026-10-27', 900, 70, 90, 30, 12),
        { ...makeEntry('2026-10-27', 500, 40, 50, 15, null), id: '2' },
      ],
      day: undefined,
      count: 2,
      fasting: false,
      total: 1400,
      targets: baseTargets,
      energyUnit: 'kcal',
      isPastDay: true,
      checkInDue: false,
      date: '2026-10-27',
      currentDate: '2026-10-28',
    }));

    expect(withFiber).toContain('Fiber');
    expect(withFiber).toContain('12 g');
    expect(withFiber).not.toMatch(/partial/i);

    const withoutFiber = renderToStaticMarkup(createElement(FoodDaySummary, {
      title: 'Tuesday, Oct 27',
      statusText: 'Complete',
      entries: [makeEntry('2026-10-27', 900, 70, 90, 30, null)],
      day: undefined,
      count: 1,
      fasting: false,
      total: 900,
      targets: baseTargets,
      energyUnit: 'kcal',
      isPastDay: true,
      checkInDue: false,
      date: '2026-10-27',
      currentDate: '2026-10-28',
    }));

    expect(withoutFiber).not.toContain('Fiber');
  });
});
