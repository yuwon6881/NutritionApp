import {describe,expect,it} from 'vitest';
import {activeMaintenanceTarget} from './maintenanceGoal';
import {calendarTarget} from './calendarProgress';
import type {AppState,Plan} from '../types';

const plan=(overrides:Partial<Plan>):Plan=>({
  id:'p1',
  date:'2026-12-01',
  revision:1,
  deleted:false,
  inputRevision:1,
  profileRevision:1,
  resultJson:'{}',
  ...overrides,
});

describe('goal transition helpers',()=>{
  it('returns null instead of throwing when active maintenance plan JSON is invalid',()=>{
    expect(activeMaintenanceTarget([plan({resultJson:'{not-json'})])).toBeNull();
    expect(activeMaintenanceTarget([
      plan({deleted:true,resultJson:JSON.stringify({effectiveGoal:'maintain',goalProgress:{goal:'maintain',targetWeight:70}})}),
      plan({id:'p2',resultJson:JSON.stringify({effectiveGoal:'maintain',goalProgress:{goal:'maintain',targetWeight:68.5}})}),
    ])).toBe(68.5);
  });

  it('breaks same-date plan ties by highest revision when resolving calendar target',()=>{
    const state={
      plans:[
        plan({id:'old',date:'2026-12-10',revision:2,resultJson:JSON.stringify({calories:2000,dailyCalories:null})}),
        plan({id:'new',date:'2026-12-10',revision:5,resultJson:JSON.stringify({calories:2650,dailyCalories:null})}),
      ],
      acceptedTargetIntervals:[],
    } as unknown as AppState;
    expect(calendarTarget(state,'2026-12-10')).toBe(2650);
  });
});
