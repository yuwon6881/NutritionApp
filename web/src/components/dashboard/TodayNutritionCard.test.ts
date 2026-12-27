import {describe,expect,it} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {AppState,Entry} from '../../types';
import type {NutritionStore} from '../../useNutritionStore';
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

describe('Today: what is left, or what is logged',()=>{
  it('puts one figure in the ring and keeps the other in its spoken name',()=>{
    const left=renderToStaticMarkup(
      createElement(EnergyRing,{total:1320,target:2409,energyUnit:'kcal',intro:false,view:'remaining'})
    );
    expect(left).toContain('>1,089</text>');
    expect(left).toContain('>kcal left</text>');
    expect(left).toContain('aria-label="1,089 kcal left, 1,320 of 2,409 kcal logged"');

    const logged=renderToStaticMarkup(
      createElement(EnergyRing,{total:1320,target:2409,energyUnit:'kcal',intro:false,view:'current'})
    );
    expect(logged).toContain('>1,320</text>');
    expect(logged).toContain('>of 2,409 kcal</text>');
    expect(logged).toContain('aria-label="1,320 of 2,409 kcal logged"');

    const noTarget=renderToStaticMarkup(
      createElement(EnergyRing,{total:1320,target:null,energyUnit:'kcal',intro:false,view:'remaining'})
    );
    expect(noTarget).toContain('>kcal logged</text>');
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
    expect(remainingHtml).toContain('<strong>92</strong><small>g left</small>');
    // What is logged against the target sits small beside the name.
    expect(remainingHtml).toContain('aria-hidden="true">41 / 133 g</small>');
    expect(remainingHtml).toContain('Protein: 41 g logged of 133 g, 92 g left');

    const currentHtml=renderToStaticMarkup(
      createElement(TodayMacros,{entries:sampleEntries,savedDay:undefined,targets,view:'current'})
    );
    expect(currentHtml).toContain('data-view="current"');
    expect(currentHtml).toContain('<strong>41</strong><small>/ 133 g</small>');
    expect(currentHtml).toContain('aria-hidden="true">92 g left</small>');
    expect(currentHtml).toContain('Protein: 41 g logged of 133 g, 92 g left');

    // Logged keeps the figure at and past the target, where Remaining would say so in words.
    const edgeEntries:Entry[]=[
      {...sampleEntries[0],id:'e2',protein:133,carbs:310,fat:null}
    ];
    const edgeCurrent=renderToStaticMarkup(
      createElement(TodayMacros,{entries:edgeEntries,savedDay:undefined,targets:{protein:133,carbs:289,fat:null},view:'current'})
    );
    expect(edgeCurrent).toContain('<strong>133</strong><small>/ 133 g</small>');
    expect(edgeCurrent).toContain('<strong>310</strong><small>/ 289 g</small>');
    expect(edgeCurrent).toContain('Not reported');
  });

  it('opens on what is left, or on the saved view, with a switch that names the other one',()=>{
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
    expect(defaultHtml).toContain('data-view="remaining"');
    expect(defaultHtml).toContain('aria-label="Show what is logged"');
    expect(defaultHtml).toContain('kcal left');
    expect(defaultHtml).toContain('>1,320 of 2,409 kcal</p>');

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
    expect(currentHtml).toContain('data-view="current"');
    expect(currentHtml).toContain('aria-label="Show what is left"');
    expect(currentHtml).toContain('of 2,409 kcal');
    expect(currentHtml).toContain('>1,089 kcal left</p>');
  });
});
