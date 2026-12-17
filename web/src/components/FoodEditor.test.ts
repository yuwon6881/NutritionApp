import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FoodEditor } from './FoodEditor';

describe('FoodEditor numeric input formatting', () => {
  it('hides floating-point noise on calories, quantity, and macros when editing an AI estimate', () => {
    const html = renderToStaticMarkup(createElement(FoodEditor, {
      title: 'Edit batch food',
      energyUnit: 'kcal',
      initial: {
        name: 'Dry wantan mee',
        source: 'AI estimate',
        quantity: 200.0000000001,
        unit: 'g',
        calories: 391.111111114,
        protein: 15.555555555,
        carbs: 51.111111111,
        fat: 13.333333333,
        fiber: 2.222222222,
      },
      onSave: async () => {},
      onClose: () => {},
    }));

    expect(html).toContain('id="food-calories"');
    expect(html).toContain('value="391.1"');
    expect(html).not.toContain('391.111111114');
    expect(html).toContain('value="200"');
    expect(html).toContain('value="15.56"');
    expect(html).toContain('value="51.11"');
    expect(html).toContain('value="13.33"');
    expect(html).toContain('value="2.22"');
  });

  it('formats calories cleanly in kJ without trailing 6-decimal noise', () => {
    const html = renderToStaticMarkup(createElement(FoodEditor, {
      title: 'Edit batch food',
      energyUnit: 'kj',
      initial: {
        name: 'Dry wantan mee',
        source: 'AI estimate',
        quantity: 200,
        unit: 'g',
        calories: 391.111111114,
        protein: 15,
        carbs: 50,
        fat: 13,
        fiber: null,
      },
      onSave: async () => {},
      onClose: () => {},
    }));

    // 391.111111114 * 4.184 = 1636.4088889... -> 1636.4
    expect(html).toContain('value="1636.4"');
    expect(html).not.toContain('1636.408');
  });
});
