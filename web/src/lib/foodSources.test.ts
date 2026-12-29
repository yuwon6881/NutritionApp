import {expect,test} from 'vitest';
import {isFatSecretSource} from './foodSources';

test('only the exact fatsecret source line needs its attribution link',()=>{
  expect(isFatSecretSource('Powered by fatsecret')).toBe(true);
  expect(isFatSecretSource('fatsecret')).toBe(true);
  expect(isFatSecretSource('Open Food Facts / ODbL / 12345678')).toBe(false);
  expect(isFatSecretSource('USDA FoodData Central')).toBe(false);
});

import {displaySource} from './foodSources';
test('displaySource drops the AI origin from a saved food',()=>{
    expect(displaySource('Saved food / AI label estimate')).toBe('Saved food');
    expect(displaySource('Open Food Facts / ODbL')).toBe('Open Food Facts / ODbL');
});

import {sourceNote} from './foodSources';
test('sourceNote says in words that an entry was typed in, and names any other source',()=>{
    expect(sourceNote('manual')).toBe('Entered by hand');
    expect(sourceNote('Saved food / AI label estimate')).toBe('Source: Saved food');
});

import {shortSource} from './foodSources';
test('shortSource keeps the name of the source and drops its licence, code and data set',()=>{
    expect(shortSource('Open Food Facts / ODbL / 12345678')).toBe('Open Food Facts');
    expect(shortSource('USDA FoodData Central')).toBe('USDA');
    expect(shortSource('Saved food / AI label estimate')).toBe('Saved food');
});
