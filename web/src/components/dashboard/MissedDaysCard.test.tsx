import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
import type {AppState} from '../../types';
import type {NutritionStore} from '../../useNutritionStore';
import {MissedDaysCard} from './MissedDaysCard';

const weighIn=(date:string)=>({id:date,revision:1,kg:80,date,deleted:false});
function render(extra:Partial<AppState>,confirmed?:boolean){
  const state={id:'a',displayName:'A',revision:1,profileRevision:1,profile:null,start:'2026-09-01',end:'2026-09-09',
    entries:[],foods:[],days:[],plans:[],weights:[weighIn('2026-09-07')],...extra} as unknown as AppState;
  return renderToStaticMarkup(createElement(MissedDaysCard,{store:{state,mutateMany:vi.fn()} as unknown as NutritionStore,current:'2026-09-09',confirmed}));
}

it('asks about the oldest open day in the page, not in a dialog',()=>{
  const html=render({});
  expect(html).toContain('No food logged for Monday, Sep 7');
  expect(html).toContain('2 days to review');
  for(const answer of ['Fasting','Not logged','Remember my choice','Decide later'])expect(html).toContain(answer);
  expect(html).toContain('Applies to these and future unlogged days.');
  // One dot a day, and each answer says what it records: nothing eaten, or an unknown amount.
  expect(html.match(/<i /g)).toHaveLength(2);
  expect(html).toContain('0 kcal');
  expect(html).toContain('<span aria-hidden="true">—</span><span class="sr-only">intake unknown</span>');
  expect(html).not.toContain('<dialog');
});

it('stays away when every day is answered or the account already has a default',()=>{
  const answered=['2026-09-07','2026-09-08'].map(date=>({id:date,revision:1,date,status:'not_logged' as const,deleted:false}));
  expect(render({days:answered})).toBe('');
  expect(render({settings:{checkInWeekday:1,revision:1,missingDayAction:'fasting'}})).toBe('');
});

it('waits for the server before asking, because a saved copy may lack that day',()=>{
  expect(render({},false)).toBe('');
});
