import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {figuresBetween,useEasedFigures} from './useEasedFigures';

it('moves every figure the same share of the way',()=>{
  expect(figuresBetween({total:0,target:2000},{total:1000,target:2400},.5)).toEqual({total:500,target:2200});
  expect(figuresBetween({total:0,target:2000},{total:1000,target:2400},1)).toEqual({total:1000,target:2400});
});

it('never draws a number on the way to or from an unknown figure',()=>{
  expect(figuresBetween<Record<string,number|null>>({protein:null,fat:30},{protein:40,fat:null},.2)).toEqual({protein:40,fat:null});
});

it('shows the figures it opens with at once',()=>{
  const Drawn=()=>createElement('p',null,useEasedFigures({total:1320}).total);
  expect(renderToStaticMarkup(createElement(Drawn))).toBe('<p>1320</p>');
});
