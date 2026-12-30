import {describe,expect,it} from 'vitest';
import {checkInDue,checkInSchedule,nextOccurrenceAfter,openCheckIn,periodStart,targetAwaitsCheckIn,weekStart} from './checkIn';
import type {AppState} from '../types';

const state=(extra:Partial<AppState>={}):Pick<AppState,'plans'|'profileRevision'|'checkIns'|'settings'>=>({
  plans:[{id:'plan',revision:4,deleted:false,date:'2026-09-01',inputRevision:3,profileRevision:3,resultJson:'{}'}],
  profileRevision:3,checkIns:[],...extra
});

describe('Monday check-ins',()=>{
  it('does not offer a weekly check-in before the first plan is accepted',()=>{
    expect(checkInDue(state({plans:[]}),'2026-09-14')).toBe(false);
    expect(checkInDue(state({plans:[{...state().plans[0],deleted:true}]}),'2026-09-14')).toBe(false);
  });
  it('uses Monday as the week boundary',()=>{
    expect(weekStart('2026-09-06')).toBe('2026-08-31');
    expect(weekStart('2026-09-07')).toBe('2026-09-07');
  });
  it('is due on the first Monday a full week after the plan, and after a profile edit',()=>{
    expect(checkInDue(state(),'2026-09-07')).toBe(false);
    expect(checkInDue(state(),'2026-09-14')).toBe(true);
    expect(checkInDue(state({profileRevision:4}),'2026-09-02')).toBe(true);
  });
  it('hides a declined week until the following Monday',()=>{
    const checkIns=[{id:'decline',revision:5,deleted:false,weekStart:'2026-09-07',date:'2026-09-08',decision:'declined',inputRevision:4,resultJson:'{}'}];
    expect(checkInDue(state({checkIns}),'2026-09-08')).toBe(false);
    expect(checkInDue(state({checkIns}),'2026-09-14')).toBe(true);
  });
  it('reports the countdown and becomes ready on the selected day',()=>{
    const scheduled=state({
      plans:[{...state().plans[0],date:'2026-09-07',checkInWeekday:1,coachingSettingsRevision:0}],
      settings:{checkInWeekday:1,revision:0}
    });
    expect(checkInSchedule(scheduled,'2026-09-10')).toEqual({due:false,nextDate:'2026-09-14',daysUntil:4,declined:false});
    expect(checkInSchedule(scheduled,'2026-09-14')).toEqual({due:true,nextDate:'2026-09-14',daysUntil:0,declined:false});
  });
  it('does not offer a check-in the day after a plan activated on Sunday',()=>{
    const sunday=state({
      plans:[{...state().plans[0],date:'2026-09-06',checkInWeekday:1,coachingSettingsRevision:0}],
      settings:{checkInWeekday:1,revision:0}
    });
    expect(checkInSchedule(sunday,'2026-09-07')).toEqual({due:false,nextDate:'2026-09-14',daysUntil:7,declined:false});
    expect(checkInDue(sunday,'2026-09-14')).toBe(true);
  });
  it('starts the next countdown after an explicit decline',()=>{
    const declined=state({
      plans:[{...state().plans[0],date:'2026-09-07',checkInWeekday:1,coachingSettingsRevision:0}],
      settings:{checkInWeekday:1,revision:0},
      checkIns:[{id:'decline',revision:5,deleted:false,weekStart:'2026-09-07',date:'2026-09-08',decision:'declined',inputRevision:4,resultJson:'{}'}]
    });
    expect(checkInSchedule(declined,'2026-09-09')).toEqual({due:false,nextDate:'2026-09-14',daysUntil:5,declined:true});
  });
});

describe('selected check-in weekdays',()=>{
  it('finds the selected period start for every weekday',()=>{
    for(let weekday=0;weekday<7;weekday++)expect(periodStart('2026-09-09',weekday)).toBe(new Date(Date.parse('2026-09-09T00:00:00Z')-((3-weekday+7)%7)*86400000).toISOString().slice(0,10));
  });
  it('waits until the first occurrence after a cadence-only change',()=>{
    const changed={...state({settings:{checkInWeekday:5,revision:8,changedDate:'2026-09-09'}}),plans:[{...state().plans[0],checkInWeekday:1}]};
    expect(nextOccurrenceAfter('2026-09-09',5)).toBe('2026-09-11');
    expect(checkInDue(changed,'2026-09-10')).toBe(false);
    expect(checkInDue(changed,'2026-09-11')).toBe(true);
  });
});

it('ordinary preference revisions do not postpone a due check-in',()=>{
  const saved=state({settings:{checkInWeekday:1,revision:9,changedDate:'2026-09-14'}});
  expect(checkInSchedule(saved,'2026-09-21').due).toBe(true);
});

const app=(extra:Partial<AppState>={})=>({
  ...state(),profile:{goal:'cut'},weights:[],start:'2026-08-01',end:'2026-09-30',phaseDecisions:[],...extra
}) as unknown as AppState;

describe('targets awaiting a check-in',()=>{
  it('hides today and later targets while a check-in is due, but never past ones',()=>{
    expect(targetAwaitsCheckIn(app(),'2026-09-14','2026-09-14')).toBe(true);
    expect(targetAwaitsCheckIn(app(),'2026-09-15','2026-09-14')).toBe(true);
    expect(targetAwaitsCheckIn(app(),'2026-09-13','2026-09-14')).toBe(false);
    expect(targetAwaitsCheckIn(app(),'2026-09-07','2026-09-07')).toBe(false);
  });
});

describe('the check-in the Dashboard offers',()=>{
  it('is ready on its day, once there is a plan to review',()=>{
    expect(openCheckIn(app(),'2026-09-07')).toMatchObject({ready:false,schedule:{due:false}});
    expect(openCheckIn(app(),'2026-09-14')).toMatchObject({ready:true,schedule:{due:true}});
    expect(openCheckIn(app({plans:[]}),'2026-09-14')).toEqual({ready:false});
    expect(openCheckIn(app({profile:null}),'2026-09-14')).toEqual({ready:false});
  });
  it('lets a finished phase be decided first, and keeps the target in force on every page meanwhile',()=>{
    const profile={goal:'gain',phaseMode:'duration',phaseStart:'2026-08-10',durationWeeks:4,weightKg:80};
    const finished=app({profile:profile as unknown as AppState['profile']});
    expect(openCheckIn(finished,'2026-09-14')).toMatchObject({ready:false,schedule:{due:true}});
    expect(targetAwaitsCheckIn(finished,'2026-09-14','2026-09-14')).toBe(false);
    const running=app({profile:{...profile,durationWeeks:12} as unknown as AppState['profile']});
    expect(openCheckIn(running,'2026-09-14').ready).toBe(true);
    expect(targetAwaitsCheckIn(running,'2026-09-14','2026-09-14')).toBe(true);
  });
  it('waits while today is not on this device yet',()=>{
    expect(openCheckIn(app({end:'2026-09-13'}),'2026-09-14').ready).toBe(false);
  });
  it('gives way to choosing what follows a finished goal',()=>{
    const phaseDecisions=[{id:'phase',revision:6,deleted:false,date:'2026-09-13',profileRevision:3,reachedBy:'scale',decision:'completed'}];
    expect(openCheckIn(app({phaseDecisions}),'2026-09-14').ready).toBe(false);
    const plans=[{...state().plans[0],resultJson:JSON.stringify({phaseComplete:true})}];
    expect(openCheckIn(app({phaseDecisions,plans}),'2026-09-14').ready).toBe(true);
  });
});
