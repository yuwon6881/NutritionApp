import {describe,expect,it} from 'vitest';
import {checkInAdjustments,checkInFigures,checkInReason} from './checkInSummary';

const evidence={windowDays:28,loggedDays:17,coverage:.6,weighIns:19,weighInSpanDays:26,meanIntake:1900,slopeKgPerDay:0,noiseKg:.3,waterFlaggedDays:0,confidence:.6,unloggedDays:11,unloggedMeanIntake:2468,contextExcluded:2,contextSettling:2,contextReinstated:1};

describe('check-in summary',()=>{
  it('prefers a hold reason, then states whether the target moved',()=>{
    expect(checkInReason({holdReason:' Holding: more logs needed. ',changed:true})).toEqual({text:'Holding: more logs needed.'});
    expect(checkInReason({changed:false,adaptive:true})).toEqual({text:'Your needs barely moved.'});
    expect(checkInReason({changed:true,adaptive:true}).text).toBe('');
  });
  it('says what is missing when the estimate was held, never that needs barely moved',()=>{
    const held=(reason:string)=>checkInReason({changed:false,adaptive:false,reason});
    expect(held('9 of 28 days logged. Holding: need at least 14 logged days, 60% coverage, and four logged days in the most recent seven.').text).toBe('Coach needs more logged days.');
    expect(held('Holding: need eight retained weigh-ins spanning 21 days').text).toBe('Coach needs more weigh-ins.');
    expect(held('Holding: your intake changed by about 400 kcal/day around Dec 1. Water and glycogen shift for about a week').detail).toMatch(/changed how much you eat/);
    expect(held('Holding: the trend and endpoint slopes disagree by more than 0.15 kg per week').detail).toMatch(/shifted suddenly/);
    expect(held('Holding: your weight trend rose about 400 kcal/day more across unlogged days').detail).toMatch(/Log them/);
    expect(held('Holding: the observed estimate is outside the supported range.').detail).toMatch(/mistakes/);
    expect(held('something new').text).toBe('Not enough recent data yet.');
    for(const reason of ['Holding: need at least 14 logged days','something new'])expect(held(reason).text).not.toMatch(/barely moved/);
  });
  it('credits the goal, not recent logs, when a held estimate still produced a new target',()=>{
    expect(checkInReason({changed:true,adaptive:false,reason:'Holding: need at least 14 logged days'}).text).toBe('Set from your goal.');
  });
  it('says how small a change was when Coach left it out, and keeps the rule for the details',()=>{
    const small=(kcal:number,energyUnit:'kcal'|'kj'='kcal')=>checkInReason({changed:false,held:{kcal,threshold:25},energyUnit});
    expect(small(-18)).toEqual({text:'Only 18 kcal lower this week.',detail:'Coach makes changes of 25 kcal or more.'});
    expect(small(12).text).toBe('Only 12 kcal higher this week.');
    expect(small(-18,'kj')).toEqual({text:'Only 75 kJ lower this week.',detail:'Coach makes changes of 105 kJ or more.'});
    expect(small(0)).toEqual({text:'It already matches your needs.'});
  });
  it('says why a maintenance plan leaves maintenance, and that it stays there until the trend is back',()=>{
    expect(checkInReason({changed:true,correction:-.15})).toEqual({text:'A small deficit until you’re back in range.'});
    expect(checkInReason({changed:true,correction:.15,limit:'weekly_step'})).toEqual({text:'A small surplus until you’re back in range.',detail:'Targets move at most 100 kcal a week, so more may follow.'});
    expect(checkInReason({changed:false,correction:-.15,held:{kcal:-5,threshold:50}}).text).toBe('A small deficit until you’re back in range.');
    expect(checkInReason({changed:true,correction:0}).text).toBe('');
  });
  it('explains a target that a limit stopped short in the details',()=>{
    expect(checkInReason({changed:true,adaptive:true,limit:'weekly_step'})).toEqual({text:'',detail:'Targets move at most 100 kcal a week, so more may follow.'});
    expect(checkInReason({changed:true,adaptive:true,limit:'weekly_step',energyUnit:'kj'}).detail).toMatch(/at most 418 kJ a week/);
    expect(checkInReason({changed:false,adaptive:true,limit:'minimum'})).toEqual({text:'This is the lowest target Coach sets.',detail:'Your weight may change more slowly than planned.'});
  });
  it('keeps every reason to one short line',()=>{
    const reasons=['need at least 14 logged days','need eight retained weigh-ins spanning 21 days','your intake changed by about 400','the trend and endpoint slopes disagree','across unlogged days','outside the supported range','other']
      .map(reason=>checkInReason({changed:false,adaptive:false,reason:`Holding: ${reason}`}));
    for(const {text} of [...reasons,checkInReason({changed:false,held:{kcal:-18,threshold:25}}),checkInReason({changed:true,correction:-.15})])expect(text.length).toBeLessThan(46);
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
    expect(checkInFigures(evidence,'kcal',{previous:2300,current:2305.4})[0]).toEqual({kind:'maintenance',label:'Maintenance estimate',value:'2,305 kcal',note:'Up 5 kcal since last plan'});
    expect(checkInFigures(evidence,'kcal',{previous:2300,current:2288})[0].note).toBe('Down 12 kcal since last plan');
    expect(checkInFigures(evidence,'kcal',{previous:2300,current:2300.2})[0].note).toBe('No change since last plan');
    expect(checkInFigures(evidence,'kcal',{previous:null,current:2300})[0]).not.toHaveProperty('note');
    expect(checkInFigures(evidence,'kcal',{previous:2300,current:null})[0].kind).toBe('logged');
  });
  it('describes ignored and restored weigh-ins in plain sentences and omits settling',()=>{
    expect(checkInAdjustments(evidence)).toEqual([
      {kind:'ignored',lead:'2 weigh-ins ignored.',detail:'You marked them as temporary.'},
      {kind:'counted',lead:'1 weigh-in counted after all.',detail:'Your weight stayed at that level.'},
    ]);
    expect(checkInAdjustments({...evidence,contextExcluded:1,contextReinstated:3})[0].detail).toMatch(/marked it as temporary/);
    expect(checkInAdjustments({...evidence,contextExcluded:0,contextSettling:4,contextReinstated:0})).toEqual([]);
    expect(checkInAdjustments(null)).toEqual([]);
  });
});
