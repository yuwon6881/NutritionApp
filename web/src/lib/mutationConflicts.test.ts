import {describe,expect,it} from 'vitest';
import type {AppState,LocalData,Mutation} from '../types';
import {extractLegacyMutationConflicts,hasOutdatedConflicts,indexConflictsByDate,reapplyConflict,resolveMutationConflicts,retainMutationConflict} from './mutationConflicts';

const state:AppState={id:'a',displayName:'A',revision:1,profileRevision:0,profile:null,start:'2026-01-01',end:'2026-01-02',entries:[],foods:[],weights:[],days:[],plans:[]};
const mutation=(id:string,date:string):Mutation=>({id,kind:'weight',recordId:`weight-${id}`,expectedRevision:1,delete:false,data:{date,kg:81}});

describe('applying a reviewed edit',()=>{
  const weightRetry={kind:'weight',recordId:'saved',expectedRevision:9,data:{date:'2026-01-02',kg:81}} as const;
  const conflicted=(op:Mutation)=>retainMutationConflict({state,queue:[]},op,'Conflict',1);

  it('queues it against exactly the revision the user was shown',()=>{
    const op:Mutation={...mutation('conflict','2026-01-02'),kind:'entry',expectedRevision:1};
    // A newer copy already on this device does not move the retry past the version that was reviewed.
    const local={...conflicted(op),state:{...state,entries:[{id:op.recordId,revision:8} as AppState['entries'][number]]}};
    const next=reapplyConflict(local,op.id,{kind:'entry',recordId:op.recordId,expectedRevision:3,data:op.data},'retry');
    expect(next.conflicts).toEqual([]);
    expect(next.queue).toEqual([{...op,id:'retry',expectedRevision:3}]);
  });

  it('refuses a deletion or an edit that is no longer held for review',()=>{
    const op={...mutation('conflict','2026-01-02'),delete:true};
    expect(()=>reapplyConflict(conflicted(op),op.id,weightRetry,'retry')).toThrow(/no longer available/i);
    expect(()=>reapplyConflict({state,queue:[]},'gone',weightRetry,'retry')).toThrow(/no longer available/i);
  });

  it('waits for a queued edit that touches the same record, or the same weigh-in date',()=>{
    const op=mutation('conflict','2026-01-02'),local=conflicted(op);
    const queued=(changes:Partial<Mutation>)=>()=>reapplyConflict({...local,queue:[{...mutation('later','2026-01-09'),...changes}]},op.id,weightRetry,'retry');
    expect(queued({recordId:'saved'})).toThrow(/pending/i);
    expect(queued({data:{date:'2026-01-02',kg:80}})).toThrow(/pending/i);
    expect(queued({kind:'weight_move',data:{date:'2026-01-08',kg:80,sourceDate:'2026-01-02'}})).toThrow(/pending/i);
    expect(queued({kind:'weight_move',data:{date:'2026-01-08',kg:80,destinationId:'saved'}})).toThrow(/pending/i);
    expect(queued({})().queue).toHaveLength(2);
    expect(queued({kind:'food',recordId:'saved'})().queue).toHaveLength(2);
  });
});

describe('card view choices',()=>{
  const settings=(id:string,data:object):Mutation=>({id,kind:'settings',recordId:'a',expectedRevision:1,delete:false,data});
  const conflictFor=(op:Mutation)=>({id:op.id,mutation:op,message:'Changed on another device.',date:null,createdAt:1});

  it('are never held for review, while real settings still are',()=>{
    const view=settings('view',{todayNutritionView:'current'});
    const mixed=settings('mixed',{todayNutritionView:'current',weightUnit:'lb'});
    const local:LocalData={state,queue:[view,mixed]};
    const next=retainMutationConflict(local,view,'Changed on another device.',1);
    expect(next.queue).toEqual([mixed]);
    expect(next.conflicts??[]).toEqual([]);
    expect(retainMutationConflict(next,mixed,'Changed on another device.',1).conflicts).toHaveLength(1);
  });

  it('keep a newer choice made while the refused one was being sent',()=>{
    const sent=settings('view',{todayNutritionView:'current'});
    const newer=settings('view',{todayNutritionView:'remaining'});
    const next=retainMutationConflict({state,queue:[newer]},sent,'Changed on another device.',1);
    expect(next.queue).toEqual([expect.objectContaining({data:{todayNutritionView:'remaining'}})]);
    expect(next.queue[0].id).not.toBe('view');
  });

  it('left for review by an earlier version are cleared, and nothing else is',()=>{
    const view=conflictFor(settings('view',{weightPeriod:'year'}));
    const weekday=conflictFor(settings('weekday',{checkInWeekday:4}));
    expect(hasOutdatedConflicts([],[weekday])).toBe(false);
    expect(hasOutdatedConflicts([],[weekday,view])).toBe(true);
    const pending=mutation('pending','2026-01-02');
    expect(extractLegacyMutationConflicts([pending],[view,weekday],10)).toEqual({queue:[pending],conflicts:[weekday],moved:0});
  });
});

describe('retained mutation conflicts',()=>{
  it('moves a failed mutation out of dispatch without changing its payload or later queue order',()=>{
    const failed=mutation('failed','2026-01-02');
    const later=mutation('later','2026-01-03');
    const local:LocalData={state,queue:[failed,later]};
    const next=retainMutationConflict(local,failed,'The record changed.',10);
    expect(next.queue).toEqual([later]);
    expect(next.conflicts).toEqual([{id:'failed',mutation:failed,message:'The record changed.',date:'2026-01-02',createdAt:10}]);
  });

  it('migrates only legacy conflict markers and keeps other rejected markers dispatchable',()=>{
    const conflict={...mutation('old-conflict','2026-01-01'),error:'Retained conflict'} as Mutation;
    const rejected={...mutation('old-rejection','2026-01-02'),error:'Invalid data (400)'} as Mutation;
    const result=extractLegacyMutationConflicts([conflict,rejected],[],10);
    expect(result.queue).toEqual([rejected]);
    expect(result.conflicts.map(item=>item.id)).toEqual(['old-conflict']);
    expect(result.conflicts[0].mutation).not.toHaveProperty('error');
    expect(result.moved).toBe(1);
  });

  it('indexes only when requested and resolves selected conflicts without touching other work',()=>{
    const local=retainMutationConflict({state,queue:[]},mutation('one','2026-01-02'),'Conflict',1);
    const withTwo=retainMutationConflict(local,mutation('two','2026-01-02'),'Conflict',2);
    const withUndated=retainMutationConflict(withTwo,{...mutation('three','2026-01-03'),data:{}},'Conflict',3);
    expect(indexConflictsByDate(withUndated.conflicts??[]).map(([date,items])=>[date,items.length])).toEqual([['undated',1],['2026-01-02',2]]);
    const resolved=resolveMutationConflicts(withUndated,['one','two']);
    expect(resolved.conflicts?.map(item=>item.id)).toEqual(['three']);
    expect(resolved.queue).toEqual([]);
  });
});