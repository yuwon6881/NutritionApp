import {describe,expect,it} from 'vitest';
import type {Plan} from '../types';
import {buildGoalHistory,currentEndKg,type GoalHistoryEntry} from './goalHistory';

const plan=(id:string,date:string,goal:string,startWeight:number,scaleWeight:number,trendWeight:number,complete=false,profileRevision=1):Plan=>({
  id,revision:1,deleted:false,date,inputRevision:1,profileRevision,
  resultJson:JSON.stringify({calories:1800,phaseComplete:complete,effectiveGoal:goal,goalProgress:{goal,startWeight,scaleWeight,trendWeight,complete}})
});

describe('goal history',()=>{
  it('reports one entry per goal with start and latest weight, newest first',()=>{
    const history=buildGoalHistory([
      plan('c','2026-10-02','lose',64,63.2,63.5),
      plan('b','2026-09-08','lose',64,63.8,63.9),
      plan('a','2026-08-01','maintain',66,66,66)
    ]);
    expect(history).toEqual([
      {startDate:'2026-09-08',goal:'lose',startKg:64,endKg:63.2,status:'active'},
      {startDate:'2026-08-01',goal:'maintain',startKg:66,endKg:66,status:'changed',endDate:'2026-09-08'}
    ]);
  });

  it('starts a new goal period on the date a new profile revision plan is accepted',()=>{
    const history=buildGoalHistory([
      plan('c','2026-10-02','lose',65,65.9,65.8,false,2),
      plan('b','2026-09-08','lose',65,65.0,65.0,false,1)
    ]);
    expect(history).toEqual([
      {startDate:'2026-10-02',goal:'lose',startKg:65,endKg:65.9,status:'active'},
      {startDate:'2026-09-08',goal:'lose',startKg:65,endKg:65.0,status:'changed',endDate:'2026-10-02'}
    ]);
  });

  it('leaves out a period replaced on the day it started',()=>{
    const history=buildGoalHistory([
      plan('c','2026-09-29','lose',65,65.9,65.8,false,2),
      plan('b','2026-09-08','lose',65,65.0,65.0,false,2),
      plan('a','2026-09-08','lose',65,65.0,65.0,false,1)
    ]);
    expect(history).toEqual([
      {startDate:'2026-09-08',goal:'lose',startKg:65,endKg:65.9,status:'active'}
    ]);
  });

  it('uses the trend weight when that is the goal metric',()=>{
    const [entry]=buildGoalHistory([plan('a','2026-09-08','lose',64,63.2,63.5)],'trend');
    expect(entry.endKg).toBe(63.5);
  });

  it('marks a completed goal with its completion date',()=>{
    const [entry]=buildGoalHistory([plan('b','2026-10-02','lose',64,60,60.2,true),plan('a','2026-09-08','lose',64,62,62.1)]);
    expect(entry).toMatchObject({status:'completed',endDate:'2026-10-02',endKg:60});
  });

  it('keeps a prior completion after a new goal or a later check-in under the same goal',()=>{
    const plans=[
      plan('d','2026-10-16','maintain',60,60,60,false,2),
      plan('c','2026-10-09','lose',64,59,59,true),
      plan('b','2026-10-02','lose',64,60,60,true),
      plan('a','2026-09-08','lose',64,62,62)
    ];
    expect(buildGoalHistory(plans)[1]).toMatchObject({status:'completed',endDate:'2026-10-02',endKg:60});
  });

  it('uses full history and prefers the recorded completion over a later accepted snapshot',()=>{
    const old={date:'2026-08-01',profileRevision:1,goal:'lose',startKg:80,scaleKg:78,trendKg:79,complete:false,completedOn:'2026-08-05'};
    const later={...old,date:'2026-08-08',scaleKg:76,trendKg:77,complete:true};
    const current={...old,date:'2026-09-01',profileRevision:2,goal:'maintain',completedOn:null};
    const history=buildGoalHistory([], 'trend', [old,later,current]);
    expect(history[1]).toMatchObject({startDate:old.date,status:'completed',endDate:old.completedOn,endKg:79});
  });

  it('keeps unknown weights absent and skips unreadable plans',()=>{
    const broken:Plan={...plan('x','2026-09-01','lose',64,1,1),resultJson:'{'};
    const empty:Plan={...plan('y','2026-09-02','lose',64,1,1),resultJson:JSON.stringify({effectiveGoal:'lose'})};
    expect(buildGoalHistory([empty,broken])).toEqual([{startDate:'2026-09-02',goal:'lose',startKg:null,endKg:null,status:'active'}]);
  });
});

describe('currentEndKg',()=>{
  it('prefers the latest weight over the last accepted plan for the active entry',()=>{
    // The last plan's weight is a snapshot from its check-in; the goal in progress reports where the weight is now.
    const entry:GoalHistoryEntry={startDate:'2026-09-08',goal:'lose',startKg:64,endKg:63.2,status:'active'};
    expect(currentEndKg(entry,62.5)).toBe(62.5);
  });

  it('falls back to the last accepted plan for the active entry when no latest weight is known',()=>{
    const entry:GoalHistoryEntry={startDate:'2026-09-08',goal:'lose',startKg:64,endKg:63.2,status:'active'};
    expect(currentEndKg(entry,null)).toBe(63.2);
  });

  it('uses latestKg for active entry when endKg is null',()=>{
    const entry:GoalHistoryEntry={startDate:'2026-09-08',goal:'lose',startKg:64,endKg:null,status:'active'};
    expect(currentEndKg(entry,62.5)).toBe(62.5);
  });

  it('returns null for active entry when neither endKg nor latestKg is available',()=>{
    const entry:GoalHistoryEntry={startDate:'2026-09-08',goal:'lose',startKg:64,endKg:null,status:'active'};
    expect(currentEndKg(entry,null)).toBeNull();
    expect(currentEndKg(entry,undefined)).toBeNull();
    expect(currentEndKg(entry)).toBeNull();
  });

  it('keeps null endKg for past entry even when latestKg is provided',()=>{
    const entry:GoalHistoryEntry={startDate:'2026-08-01',goal:'maintain',startKg:66,endKg:null,status:'changed',endDate:'2026-09-08'};
    expect(currentEndKg(entry,62.5)).toBeNull();
  });

  it('keeps endKg for past entry',()=>{
    const entry:GoalHistoryEntry={startDate:'2026-08-01',goal:'maintain',startKg:66,endKg:66,status:'changed',endDate:'2026-09-08'};
    expect(currentEndKg(entry,62.5)).toBe(66);
  });

  it('measures start and end with the same metric when trend is chosen',()=>{
    const history=buildGoalHistory([
      plan('b','2026-10-20','lose',66.3,66.9,66.4),
      plan('a','2026-10-13','lose',66.3,66.3,66.0)
    ],'trend');
    expect(history[0].startKg).toBe(66.0);
    expect(history[0].endKg).toBe(66.4);
  });
});
