import {describe,expect,it} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {AppState,Entry} from '../../types';
import type {NutritionStore} from '../../useNutritionStore';
import {EnergyOverview} from '../EnergyOverview';
import {EnergyRing} from '../EnergyRing';
import {TodayMacros} from './TodayMacros';
import {TodayNutritionCard} from './TodayNutritionCard';

const sampleEntries:Entry[]=[
  {
    id:'e1',
    revision:1,
    deleted:false,
    date:'2026-11-28',
    name:'Chicken bowl',
    calories:1320,
    protein:41,
    carbs:28,
    fat:5,
    fiber:4,
    source:'manual',
    quantity:1,
    unit:'serving',
  }
];

describe('TodayNutritionCard Remaining and Logged views',()=>{
  it('renders EnergyOverview with left/logged swapped cleanly between Remaining and Logged views',()=>{
    const remainingHtml=renderToStaticMarkup(
      createElement(EnergyOverview,{total:1320,target:2409,energyUnit:'kcal',intro:false,view:'remaining'})
    );
    expect(remainingHtml).toContain('1,320');
    expect(remainingHtml).toContain('kcal logged');
    expect(remainingHtml).toContain('1,089');
    expect(remainingHtml).toContain('kcal left');
    expect(remainingHtml).toContain('2,409');
    expect(remainingHtml).toContain('kcal target');
    expect(remainingHtml).toContain('1,089 kcal left, 1,320 of 2,409 kcal logged');

    const currentHtml=renderToStaticMarkup(
      createElement(EnergyOverview,{total:1320,target:2409,energyUnit:'kcal',intro:false,view:'current'})
    );
    expect(currentHtml).toContain('1,089');
    expect(currentHtml).toContain('kcal left');
    expect(currentHtml).toContain('1,320');
    expect(currentHtml).toContain('kcal logged');
    expect(currentHtml).toContain('2,409');
    expect(currentHtml).toContain('kcal target');
    expect(currentHtml).toContain('1,320 of 2,409 kcal logged');
  });

  it('handles over-target calories in EnergyRing and preserves pending preview',()=>{
    const overRemaining=renderToStaticMarkup(
      createElement(EnergyRing,{total:2600,target:2409,energyUnit:'kcal',intro:false,view:'remaining'})
    );
    expect(overRemaining).toContain('191');
    expect(overRemaining).toContain('kcal over');
    expect(overRemaining).toContain('ring-over');

    const batchPreview=renderToStaticMarkup(
      createElement(EnergyRing,{total:1320,target:2409,pending:400,energyUnit:'kcal',intro:false})
    );
    expect(batchPreview).toContain('689');
    expect(batchPreview).toContain('left');
    expect(batchPreview).toContain('1,720 of 2,409 kcal after logging');
  });

  it('renders TodayMacros in Remaining and Logged views including over, on-target, no-target, and unknown states',()=>{
    const targets={protein:133,carbs:289,fat:80};
    const remainingHtml=renderToStaticMarkup(
      createElement(TodayMacros,{entries:sampleEntries,savedDay:undefined,targets,view:'remaining'})
    );
    expect(remainingHtml).toContain('data-view="remaining"');
    expect(remainingHtml).toContain('92');
    expect(remainingHtml).toContain('g left');
    expect(remainingHtml).toContain('41');
    expect(remainingHtml).toContain('/ 133 g');

    const currentHtml=renderToStaticMarkup(
      createElement(TodayMacros,{entries:sampleEntries,savedDay:undefined,targets,view:'current'})
    );
    expect(currentHtml).toContain('data-view="current"');
    expect(currentHtml).toContain('41');
    expect(currentHtml).toContain('<small>g logged</small>');
    expect(currentHtml).toContain('of 133 g');
    expect(currentHtml).not.toContain('<small>g left</small>');
    expect(currentHtml).toContain('Protein: 41 g logged of 133 g, 92 g left');

    // On-target and over-target in Current view show numeric logged grams instead of checkmarks or "g over"
    const edgeEntries:Entry[]=[
      {...sampleEntries[0],id:'e2',protein:133,carbs:310,fat:null}
    ];
    const edgeCurrent=renderToStaticMarkup(
      createElement(TodayMacros,{entries:edgeEntries,savedDay:undefined,targets:{protein:133,carbs:289,fat:null},view:'current'})
    );
    expect(edgeCurrent).toContain('133');
    expect(edgeCurrent).toContain('310');
    expect(edgeCurrent).toContain('g logged');
    expect(edgeCurrent).toContain('Not reported');
    expect(edgeCurrent).toContain('No target');
    expect(edgeCurrent).not.toContain('macro-ring-check');
  });

  it('wraps Energy and Macronutrients in a SwipeCarousel with Remaining active by default and Logged when saved',()=>{
    const makeStore=(todayNutritionView?:'remaining'|'current')=>({
      state:{
        id:'user-1',
        displayName:'Alice',
        revision:1,
        profileRevision:1,
        profile:null,
        start:'2026-11-01',
        end:'2026-11-28',
        entries:sampleEntries,
        foods:[],
        weights:[],
        days:[],
        plans:[],
        settings:{
          revision:1,
          checkInWeekday:1,
          todayNutritionView:todayNutritionView??null,
        }
      } as AppState,
      mutate:async()=>undefined,
    }) as unknown as NutritionStore;

    const defaultHtml=renderToStaticMarkup(
      createElement(TodayNutritionCard,{
        store:makeStore(),
        entries:sampleEntries,
        savedDay:undefined,
        total:1320,
        targets:{calories:2409,protein:133,carbs:289,fat:80},
        energyUnit:'kcal',
        intro:false,
        goalDecision:false,
        checkIn:undefined,
        checkInReady:false,
        onOpenCheckIn:()=>{},
        onOpenGoal:()=>{},
      })
    );
    expect(defaultHtml).toContain('aria-label="Today nutrition view"');
    expect(defaultHtml).toMatch(/aria-pressed="true"[^>]*>Remaining</);
    expect(defaultHtml).toMatch(/aria-pressed="false"[^>]*>Logged</);

    const currentHtml=renderToStaticMarkup(
      createElement(TodayNutritionCard,{
        store:makeStore('current'),
        entries:sampleEntries,
        savedDay:undefined,
        total:1320,
        targets:{calories:2409,protein:133,carbs:289,fat:80},
        energyUnit:'kcal',
        intro:false,
        goalDecision:false,
        checkIn:undefined,
        checkInReady:false,
        onOpenCheckIn:()=>{},
        onOpenGoal:()=>{},
      })
    );
    expect(currentHtml).toMatch(/aria-pressed="true"[^>]*>Logged</);
    expect(currentHtml).toMatch(/aria-pressed="false"[^>]*>Remaining</);
  });
});
