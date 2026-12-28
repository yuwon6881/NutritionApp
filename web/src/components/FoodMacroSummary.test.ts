import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {FoodMacroSummary} from './FoodMacroSummary';
import {FoodTimeSummary} from './FoodTimeSummary';
import {macroGrams} from '../lib/format';
import type {Entry} from '../types';

describe('macros in a list of foods',()=>{
  it('states whole grams, never turning a trace into zero or an unknown into a number',()=>{
    expect(macroGrams(31.5)).toBe('32');
    expect(macroGrams(.3)).toBe('<1');
    expect(macroGrams(0)).toBe('0');
    expect(macroGrams(null)).toBe('—');
  });

  it('always draws three columns and keeps the exact grams in its spoken name',()=>{
    const html=renderToStaticMarkup(createElement(FoodMacroSummary,{protein:23.6,carbs:null,fat:.3}));
    expect(html).toContain('aria-label="Macros: Protein 23.6 g, Carbs — g, Fat 0.3 g"');
    expect(html.match(/class="food-macro /g)).toHaveLength(3);
  });

  it('sums a sitting under its own name',()=>{
    const food=(calories:number,protein:number|null)=>({calories,protein,carbs:10,fat:2,date:'2026-11-16'}) as unknown as Entry;
    const html=renderToStaticMarkup(createElement(FoodTimeSummary,{entries:[food(100,4),food(250,6)],energyUnit:'kcal'}));
    expect(html).toContain('aria-label="Time group totals"');
    expect(html).toContain('350 <small>kcal</small>');
    expect(html).toContain('Total macros: Protein 10 g, Carbs 20 g, Fat 4 g');
  });
});
