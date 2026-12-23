import {describe,expect,it} from 'vitest';
import type {AppState,LocalData,Mutation} from '../types';
import {extractLegacyMutationConflicts,hasOutdatedConflicts,indexConflictsByDate,reapplyEntryConflict,resolveMutationConflicts,retainMutationConflict} from './mutationConflicts';

const state:AppState={id:'a',displayName:'A',revision:1,profileRevision:0,profile:null,start:'2026-01-01',end:'2026-01-02',entries:[],foods:[],weights:[],days:[],plans:[]};
const mutation=(id:string,date:string):Mutation=>({id,kind:'weight',recordId:`weight-${id}`,expectedRevision:1,delete:false,data:{date,kg:81}});

it('retries only a retained diary edit with the revision reviewed by the user',()=>{
  const op:Mutation={...mutation('conflict','2026-01-02'),kind:'entry',expectedRevision:1};
  const local=retainMutationConflict({state,queue:[]},op,'Conflict',1);
  const next=reapplyEntryConflict(local,op.id,3,'retry');
  expect(next.conflicts).toEqual([]);
  expect(next.queue).toEqual([{...op,id:'retry',expectedRevision:3}]);
  expect(()=>reapplyEntryConflict({...local,queue:[op]},op.id,3,'retry')).toThrow(/pending/i);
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