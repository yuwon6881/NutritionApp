import {describe,expect,it} from 'vitest';
import type {CoachResult,Profile} from '../types';
import {resolveMaintenanceWeight} from './goalPhase';
import {correctionNote,maintenanceStanding,standingLabel} from './maintenanceGoal';
import {defaultUnits} from './units';

describe('where the trend stands in the maintenance range',()=>{
  it('places the trend on a scale twice as wide as the range and stops at its ends',()=>{
    expect(maintenanceStanding(75,75)).toMatchObject({state:'in',offKg:0,position:.5});
    expect(maintenanceStanding(75,75+1.5/2.2046226218).position).toBeCloseTo(.75);
    expect(maintenanceStanding(75,80)).toMatchObject({state:'above',position:1});
    expect(maintenanceStanding(75,70).offKg).toBeCloseTo(4.32,2);
    expect(maintenanceStanding(75,null)).toMatchObject({state:'unknown',position:null});
  });
  it('says how far outside it is, never as zero',()=>{
    expect(standingLabel(maintenanceStanding(75,75.6),defaultUnits)).toBe('In range');
    expect(standingLabel(maintenanceStanding(75,76.2),defaultUnits)).toBe('0.5 kg above range');
    expect(standingLabel(maintenanceStanding(75,73.8),{...defaultUnits,weight:'lb'})).toBe('1.1 lb below range');
    expect(standingLabel(maintenanceStanding(75,75.7),defaultUnits)).toBe('Just above range');
  });
});

describe('what Coach does outside the range',()=>{
  const profile={goal:'maintain',heightCm:175,targetWeightKg:75} as Profile;
  const plan=(goalRatePercent:number)=>({effectiveGoal:'maintain',goalRatePercent}) as CoachResult;
  it('says whether the accepted target already corrects for it',()=>{
    expect(correctionNote(profile,75.3,plan(0))).toBeNull();
    expect(correctionNote(profile,76,plan(0))).toBe('Your next check-in will ask for a little less than maintenance until your trend is back in range.');
    expect(correctionNote(profile,76,plan(-.15))).toBe('Your target already asks for a little less than maintenance until your trend is back in range.');
    expect(correctionNote(profile,74,plan(-.15))).toMatch(/^Your next check-in will ask for a little more/);
  });
  it('promises nothing where Coach never sets a deficit',()=>{
    expect(correctionNote({...profile,targetWeightKg:55},58,plan(0))).toBeNull();
  });
});

describe('the weight a new maintenance phase offers',()=>{
  const day=(offset:number)=>new Date(Date.UTC(2026,10,1+offset)).toISOString().slice(0,10);
  it('starts from the trend, so one heavy morning does not open the phase outside its own range',()=>{
    const weights=Array.from({length:21},(_,index)=>({date:day(index),kg:index===20?76.4:75}));
    const offered=resolveMaintenanceWeight(weights,day(20),90);
    expect(offered).toBeGreaterThanOrEqual(75);
    expect(maintenanceStanding(offered,75.1).state).toBe('in');
  });
  it('uses the only weigh-in, or the profile weight before the first one',()=>{
    expect(resolveMaintenanceWeight([{date:day(0),kg:81}],day(3),90)).toBe(81);
    expect(resolveMaintenanceWeight([],day(3),90)).toBe(90);
  });
});
