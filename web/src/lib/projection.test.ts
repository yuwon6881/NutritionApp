import {describe,it,expect} from 'vitest';
import {enqueueMutation,markForRetry,project,rebaseAfterOwnWrite,wireMutation} from './projection';
import {trend} from './format';
import type {AppState,LocalData,Mutation,Profile} from '../types';
const state:AppState={id:'a',displayName:'a',revision:1,profileRevision:0,profile:null,start:'2026-01-01',end:'2026-03-01',entries:[],foods:[],weights:[],days:[{id:'d',revision:1,deleted:false,date:'2026-02-01',status:'complete'}],plans:[]};
describe('offline projection',()=>{
it('reuses an empty queue and only copies collections affected by a weight edit',()=>{
  expect(project(state,[])).toBe(state);
  const result=project(state,[{id:'w',kind:'weight',recordId:'w',expectedRevision:0,delete:false,data:{date:'2026-02-01',kg:80}}]);
  expect(result.weights).not.toBe(state.weights);
  expect(result.entries).toBe(state.entries);
  expect(result.foods).toBe(state.foods);
  expect(result.days).toBe(state.days);
  expect(result.plans).toBe(state.plans);
  expect(state.weights).toHaveLength(0);
});
it('isolates touched day records even when their status was already incomplete',()=>{
  const original={...state,days:[{...state.days[0],status:'incomplete' as const}]};
  const result=project(original,[{id:'m',kind:'entry',recordId:'e',expectedRevision:0,delete:false,data:{date:'2026-02-01',calories:130}}]);
  result.days[0].revision=99;
  expect(original.days[0].revision).toBe(1);
});
it('marks edited days incomplete before sync and preserves unknown nutrients',()=>{const op:Mutation={id:'m',kind:'entry',recordId:'e',expectedRevision:0,delete:false,data:{date:'2026-02-01',name:'Rice',calories:130,protein:null}};const result=project(state,[op]);expect(result.days[0].status).toBe('incomplete');expect(result.entries[0].protein).toBeNull();expect(state.days[0].status).toBe('complete');});
it('retains weigh-in context in the offline projection and replay payload',()=>{
  const op:Mutation={id:'weight',kind:'weight',recordId:'w',expectedRevision:0,delete:false,data:{date:'2026-02-01',kg:82,context:'stress'}};
  const queue=enqueueMutation({state,queue:[]},op).queue;
  expect(project(state,queue).weights[0]).toMatchObject({kg:82,context:'stress'});
  expect(wireMutation(queue[0]).data).toEqual({date:'2026-02-01',kg:82,context:'stress'});
});
it('rebases only subsequent writes to the same record',()=>{const op:Mutation={id:'m',kind:'weight',recordId:'w',expectedRevision:0,delete:false,data:{}};const queue=[op,{...op,id:'n'},{...op,id:'o',recordId:'other',expectedRevision:3}];expect(rebaseAfterOwnWrite(queue,op,5).map(q=>q.expectedRevision)).toEqual([5,3]);});
it('keeps a settings change coalesced during its in-flight write',()=>{
  const sent:Mutation={id:'settings',kind:'settings',recordId:'a',expectedRevision:4,delete:false,data:{checkInWeekday:1,weightUnit:'kg'}};
  const coalesced={...sent,data:{checkInWeekday:1,weightUnit:'lb'}};
  const remaining=rebaseAfterOwnWrite([coalesced],sent,5,()=>'00000000-0000-0000-0000-000000000001');
  expect(remaining).toEqual([{...coalesced,id:'00000000-0000-0000-0000-000000000001',expectedRevision:5}]);
});
it('uses the latest acknowledged revision when a settings edit is queued after a response',()=>{
  const current={state:{...state,settings:{checkInWeekday:1,revision:27}},queue:[]};
  const op:Mutation={id:'settings',kind:'settings',recordId:'a',expectedRevision:26,delete:false,data:{weightUnit:'kg'}};
  expect(enqueueMutation(current,op).queue[0].expectedRevision).toBe(27);
});
it('uses the latest acknowledged revision when a record edit is queued after a response',()=>{
  const current={state:{...state,entries:[{...state.entries[0],id:'e1',revision:5}]},queue:[]};
  const op:Mutation={id:'m',kind:'entry',recordId:'e1',expectedRevision:4,delete:false,data:{name:'Oats'}};
  expect(enqueueMutation(current,op).queue[0].expectedRevision).toBe(5);
});
it('keeps a profile edit on the revision it was built from once another device has changed the profile',()=>{
  const started={goal:'maintain',heightCm:170} as Profile;
  const newer={goal:'lose',heightCm:171} as Profile;
  const op:Mutation={id:'mine',kind:'profile',recordId:'a',expectedRevision:1,delete:false,data:{goal:'maintain',heightCm:165}};
  const saved=(profile:Profile):LocalData=>({state:{...state,profile,profileRevision:3},queue:[]});
  // A conflict review, not a silent overwrite, settles two different profiles.
  expect(enqueueMutation(saved(newer),{...op,basedOn:started}).queue[0].expectedRevision).toBe(1);
  expect(enqueueMutation(saved(newer),op).queue[0].expectedRevision).toBe(1);
  // This device's own save, acknowledged before the form noticed, is still the profile being edited.
  expect(enqueueMutation(saved(started),{...op,basedOn:started}).queue[0].expectedRevision).toBe(3);
});
it('never merges a new settings edit into an operation that may already have reached the server',()=>{
  const sent:Mutation={id:'settings',kind:'settings',recordId:'a',expectedRevision:26,delete:false,data:{weightUnit:'kg'},retryAt:5};
  const current={state:{...state,settings:{checkInWeekday:1,revision:26}},queue:[sent]};
  const next=enqueueMutation(current,{id:'later',kind:'settings',recordId:'a',expectedRevision:26,delete:false,data:{energyUnit:'kj'}});
  expect(next.queue).toEqual([sent,expect.objectContaining({id:'later',data:{energyUnit:'kj'}})]);
  const again=enqueueMutation(next,{id:'third',kind:'settings',recordId:'a',expectedRevision:26,delete:false,data:{weightUnit:'lb'}});
  expect(again.queue).toHaveLength(2);expect(again.queue[1]).toMatchObject({id:'later',data:{energyUnit:'kj',weightUnit:'lb'}});
});
it('keeps card view choices apart from real settings, each merging only with its own kind',()=>{
  const settings=(id:string,data:object):Mutation=>({id,kind:'settings',recordId:'a',expectedRevision:26,delete:false,data});
  const start:LocalData={state:{...state,settings:{checkInWeekday:1,revision:26}},queue:[]};
  const queue=[settings('unit',{weightUnit:'lb'}),settings('card',{todayNutritionView:'current'}),
    settings('period',{weightPeriod:'year'}),settings('day',{checkInWeekday:4})]
    .reduce<LocalData>((local,op)=>enqueueMutation(local,op),start).queue;
  expect(queue).toEqual([
    expect.objectContaining({id:'unit',data:{weightUnit:'lb',checkInWeekday:4}}),
    expect.objectContaining({id:'card',data:{todayNutritionView:'current',weightPeriod:'year'}})
  ]);
});
it('does not let an accepted view choice vouch for a later settings edit',()=>{
  const view:Mutation={id:'card',kind:'settings',recordId:'a',expectedRevision:4,delete:false,data:{todayNutritionView:'current'}};
  const unit:Mutation={...view,id:'unit',data:{weightUnit:'lb'}};
  expect(rebaseAfterOwnWrite([view,unit],view,9)).toEqual([unit]);
  expect(rebaseAfterOwnWrite([unit,view],unit,9)).toEqual([{...view,expectedRevision:9}]);
});
it('splits data coalesced in flight from a lost request so the retry replays exactly what was sent',()=>{
  const sent:Mutation={id:'settings',kind:'settings',recordId:'a',expectedRevision:26,delete:false,data:{weightUnit:'kg'}};
  const merged={...sent,data:{weightUnit:'kg',energyUnit:'kj'}};
  expect(markForRetry([merged],sent,9,()=>'split')).toEqual([{...sent,retryAt:9},{...merged,id:'split',retryAt:undefined}]);
  expect(markForRetry([sent],sent,9)).toEqual([{...sent,retryAt:9}]);
});
it('coalesces settings data without changing the in-flight revision',()=>{
  const queued:Mutation={id:'settings',kind:'settings',recordId:'a',expectedRevision:26,delete:false,data:{weightUnit:'kg'}};
  const current={state:{...state,settings:{checkInWeekday:1,revision:26}},queue:[queued]};
  const op:Mutation={...queued,id:'next',data:{heightUnit:'cm'}};
  expect(enqueueMutation(current,op).queue).toEqual([{...queued,data:{weightUnit:'kg',heightUnit:'cm'}}]);
});
it('keeps the weight goal basis when a units or unlogged-day edit omits it',()=>{
  const trending={...state,settings:{checkInWeekday:1,revision:4,weightGoalMetric:'trend' as const}};
  const units:Mutation={id:'units',kind:'settings',recordId:'a',expectedRevision:4,delete:false,data:{checkInWeekday:1,weightUnit:'lb'}};
  const decision:Mutation={id:'decision',kind:'settings',recordId:'a',expectedRevision:4,delete:false,data:{checkInWeekday:1,missingDayAction:'fasting'}};
  const queue=enqueueMutation({state:trending,queue:[units]},decision).queue;
  expect(project(trending,queue).settings).toMatchObject({weightGoalMetric:'trend',weightUnit:'lb',missingDayAction:'fasting'});
});
it('never sends a legacy review marker as mutation content',()=>{const op={id:'m',kind:'day',recordId:'d',expectedRevision:1,delete:false,data:{},error:'conflict'} as Mutation;expect(wireMutation(op)).not.toHaveProperty('error');});
it('projects cadence edits without changing the active profile revision',()=>{
  const withPlan={...state,profileRevision:7,settings:{checkInWeekday:1,revision:4}};
  const op:Mutation={id:'settings',kind:'settings',recordId:'a',expectedRevision:4,delete:false,data:{checkInWeekday:5,missingDayAction:'fasting'}};
  const result=project(withPlan,[op]);
  expect(result.settings).toEqual({checkInWeekday:5,revision:4,missingDayAction:'fasting'});
  expect(result.profileRevision).toBe(7);
  expect(result.plans).toEqual(withPlan.plans);
});
it('matches time-aware seven-day smoothing',()=>expect(trend([{date:'2026-01-01',kg:80},{date:'2026-01-08',kg:82}])[1].kg).toBe(81));
it('projects and coalesces dashboard chart preferences without dropping existing settings',()=>{
  const initial={...state,settings:{checkInWeekday:1,revision:10,progressTab:'weight' as const,weightChartView:'both' as const}};
  const pref1:Mutation={id:'pref1',kind:'settings',recordId:'a',expectedRevision:10,delete:false,data:{progressTab:'energy',energyChartView:'balance'}};
  const pref2:Mutation={id:'pref2',kind:'settings',recordId:'a',expectedRevision:10,delete:false,data:{weightPeriod:'six-months',energyPeriod:'year'}};
  const queue=enqueueMutation(enqueueMutation({state:initial,queue:[]},pref1),pref2).queue;
  expect(queue).toHaveLength(1);
  expect(queue[0].data).toEqual({progressTab:'energy',energyChartView:'balance',weightPeriod:'six-months',energyPeriod:'year'});
  const projected=project(initial,queue);
  expect(projected.settings).toMatchObject({
    checkInWeekday:1,
    revision:10,
    progressTab:'energy',
    weightChartView:'both',
    energyChartView:'balance',
    weightPeriod:'six-months',
    energyPeriod:'year'
  });
});
});

describe('queued deletes of records missing from the projected state',()=>{
  // A history window, or a refresh after another device's delete, can lack the record a queued delete targets.
  const withEntry:AppState={...state,entries:[{id:'kept',revision:1,deleted:false,date:'2026-02-02',name:'Oats',calories:300,quantity:1,unit:'serving'} as AppState['entries'][number]]};
  it.each([
    ['entry','entries'],
    ['weight','weights'],
    ['food','foods'],
  ] as const)('leaves %s state unchanged instead of inventing a dateless record',(kind,key)=>{
    const op:Mutation={id:`delete-${kind}`,kind,recordId:'absent',expectedRevision:3,delete:true,data:{}};
    const result=project(withEntry,[op]);
    expect(result[key]).toEqual(withEntry[key]);
  });
  it('still sorts the collection when another queued edit is present',()=>{
    const queue:Mutation[]=[
      {id:'add',kind:'entry',recordId:'new',expectedRevision:0,delete:false,data:{date:'2026-02-01',name:'Rice',calories:130}},
      {id:'gone',kind:'entry',recordId:'absent',expectedRevision:2,delete:true,data:{}},
    ];
    expect(project(withEntry,queue).entries.map(entry=>entry.id)).toEqual(['new','kept']);
  });
});
