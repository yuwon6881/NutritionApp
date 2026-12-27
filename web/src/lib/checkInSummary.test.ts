import {describe,expect,it} from 'vitest';
import {checkInAdjustments,checkInFigures,checkInHeadline} from './checkInSummary';

const evidence={windowDays:28,loggedDays:17,coverage:.6,weighIns:19,weighInSpanDays:26,meanIntake:1900,slopeKgPerDay:0,noiseKg:.3,waterFlaggedDays:0,confidence:.6,unloggedDays:11,unloggedMeanIntake:2468,contextExcluded:2,contextSettling:2,contextReinstated:1};

describe('check-in summary',()=>{
  it('prefers a hold reason, then states whether the target moved',()=>{
    expect(checkInHeadline({holdReason:' Holding: more logs needed. ',changed:true})).toBe('Holding: more logs needed.');
    expect(checkInHeadline({changed:false,adaptive:true})).toBe('Your estimated needs barely moved, so your target stays the same.');
    expect(checkInHeadline({changed:true,adaptive:true})).toBe('Updated from your recent food logs and weigh-ins.');
  });
  it('says what is missing when the estimate was held, never that needs barely moved',()=>{
    const held=(reason:string)=>checkInHeadline({changed:false,adaptive:false,reason});
    expect(held('9 of 28 days logged. Holding: need at least 14 logged days, 60% coverage, and four logged days in the most recent seven.')).toMatch(/needs more logged days/);
    expect(held('Holding: need eight retained weigh-ins spanning 21 days')).toMatch(/needs more weigh-ins/);
    expect(held('Holding: your intake changed by about 400 kcal/day around Dec 1. Water and glycogen shift for about a week')).toMatch(/change in how much you eat/);
    expect(held('Holding: the trend and endpoint slopes disagree by more than 0.15 kg per week')).toMatch(/shift in your weight/);
    expect(held('Holding: your weight trend rose about 400 kcal/day more across unlogged days')).toMatch(/log those days/);
    expect(held('Holding: the observed estimate is outside the supported range.')).toMatch(/check them for mistakes/);
    expect(held('something new')).toMatch(/not enough recent data/i);
    for(const reason of ['Holding: need at least 14 logged days','something new'])expect(held(reason)).not.toMatch(/barely moved/);
  });
  it('credits the goal, not recent logs, when a held estimate still produced a new target',()=>{
    expect(checkInHeadline({changed:true,adaptive:false,reason:'Holding: need at least 14 logged days'})).toBe('Set from your goal and current estimate. Coach will adjust it as you log food and weigh in.');
  });
  it('says how small a change was when Coach left it out',()=>{
    const small=(kcal:number,energyUnit:'kcal'|'kj'='kcal')=>checkInHeadline({changed:false,held:{kcal,threshold:25},energyUnit});
    expect(small(-18)).toBe('Your target would only drop by 18 kcal, so it stays the same. Coach makes changes of 25 kcal or more.');
    expect(small(12)).toMatch(/would only rise by 12 kcal/);
    expect(small(-18,'kj')).toBe('Your target would only drop by 75 kJ, so it stays the same. Coach makes changes of 105 kJ or more.');
    expect(small(0)).toBe('Your target already matches your estimated needs, so it stays the same.');
  });
  it('says why a maintenance plan leaves maintenance, and that it stays there until the trend is back',()=>{
    expect(checkInHeadline({changed:true,correction:-.15})).toBe('Your trend weight is above your range, so this is a small deficit to bring it back.');
    expect(checkInHeadline({changed:true,correction:.15,limit:'weekly_step'})).toMatch(/below your range, so this is a small surplus to bring it back\. Targets move at most 100 kcal/);
    expect(checkInHeadline({changed:false,correction:-.15,held:{kcal:-5,threshold:50}})).toBe('Your trend weight is still above your range, so the small deficit stays.');
    expect(checkInHeadline({changed:true,correction:0})).toBe('Updated from your recent food logs and weigh-ins.');
  });
  it('explains a target that a limit stopped short',()=>{
    expect(checkInHeadline({changed:true,adaptive:true,limit:'weekly_step'})).toBe('Updated from your recent food logs and weigh-ins. Targets move at most 100 kcal a week, so more may follow.');
    expect(checkInHeadline({changed:true,adaptive:true,limit:'weekly_step',energyUnit:'kj'})).toMatch(/at most 418 kJ a week/);
    expect(checkInHeadline({changed:false,adaptive:true,limit:'minimum'})).toBe('This is the lowest target Coach sets, so your weight may change more slowly than you planned.');
  });
  it('shows evidence as short figures and omits unknown ones',()=>{
    expect(checkInFigures(evidence,'kcal')).toEqual([
      {kind:'logged',label:'Days logged',value:'17 of 28'},
      {kind:'unlogged',label:'Unlogged days',value:'11',note:'Counted at about 2,470 kcal a day'},
      {kind:'weighIns',label:'Weigh-ins',value:'19',note:'Across 26 days'},
    ]);
    // The intake estimate is kcal on the wire; a kJ account reads it converted, not relabelled.
    expect(checkInFigures(evidence,'kj')[1].note).toBe('Counted at about 10,334 kJ a day');
    expect(checkInFigures({...evidence,unloggedDays:0},'kcal').map(f=>f.label)).toEqual(['Days logged','Weigh-ins']);
    expect(checkInFigures(null,'kcal')).toEqual([]);
  });
  it('leads with the maintenance estimate and how far it moved, so a held week still shows progress',()=>{
    expect(checkInFigures(evidence,'kcal',{previous:2300,current:2305.4})[0]).toEqual({kind:'maintenance',label:'Maintenance estimate',value:'2,305 kcal',note:'Up 5 kcal since your last plan'});
    expect(checkInFigures(evidence,'kcal',{previous:2300,current:2288})[0].note).toBe('Down 12 kcal since your last plan');
    expect(checkInFigures(evidence,'kcal',{previous:2300,current:2300.2})[0].note).toBe('No change since your last plan');
    expect(checkInFigures(evidence,'kcal',{previous:null,current:2300})[0]).not.toHaveProperty('note');
    expect(checkInFigures(evidence,'kcal',{previous:2300,current:null})[0].kind).toBe('logged');
  });
  it('describes ignored and restored weigh-ins in plain sentences and omits settling',()=>{
    expect(checkInAdjustments(evidence)).toEqual([
      {kind:'ignored',lead:'2 weigh-ins ignored.',detail:"You marked them as temporary, so they didn't affect your calories."},
      {kind:'counted',lead:'1 weigh-in counted after all.',detail:'Your weight stayed at that level, so it was real.'},
    ]);
    expect(checkInAdjustments({...evidence,contextExcluded:1,contextReinstated:3})[0].detail).toMatch(/marked it as temporary, so it didn't/);
    expect(checkInAdjustments({...evidence,contextExcluded:0,contextSettling:4,contextReinstated:0})).toEqual([]);
    expect(checkInAdjustments(null)).toEqual([]);
  });
});
