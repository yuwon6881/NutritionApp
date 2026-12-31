import {describe,expect,it} from 'vitest';
import type {AppState,PhaseDecision,Profile,ProfileDraft} from '../types';
import {finishedGoal,goalCalories,withGoal} from './nextGoal';

const today='2026-09-08';
const day=(ago:number)=>new Date(Date.parse(today)-ago*86400000).toISOString().slice(0,10);
/** Eight weeks up from 75 to 77.5 kg. */
const climb=Array.from({length:57},(_,index)=>({id:`w${index}`,revision:1,deleted:false,date:day(56-index),kg:75+index*2.5/56}));
const bulk={age:30,dateOfBirth:null,heightCm:180,weightKg:75,sex:'male',activity:1.4,goal:'gain',maintenance:null,proteinGrams:null,resistanceTraining:false,pregnancyOrBreastfeeding:false,medicalNutrition:false,
  timeZone:'UTC',phaseMode:'duration',phaseStart:day(56),durationWeeks:8,phaseStartWeightKg:75,targetWeightKg:null,goalRatePercent:.25} as Profile;
const done:PhaseDecision={id:'phase',revision:5,deleted:false,date:today,profileRevision:3,reachedBy:'duration',decision:'completed'};
const app=(patch:Partial<AppState>={})=>({profile:bulk,profileRevision:3,start:day(89),end:day(-1),weights:climb,weightTrendSeed:[],entries:[],foods:[],days:[],checkIns:[],plans:[],
  settings:{checkInWeekday:1,revision:1},phaseDecisions:[done],...patch}) as unknown as AppState;

describe('the goal that is over',()=>{
  it('tells the change, the time, the weekly pace and the trend that got there',()=>{
    const goal=finishedGoal(app(),today)!;
    expect(goal).toMatchObject({title:'Bulking finished',change:'+2.5 kg',facts:['8 weeks','0.3 kg a week'],ends:['75 kg','77.5 kg']});
    expect(goal.line[0]).toMatchObject({x:0});
    expect(goal.line.at(-1)).toMatchObject({x:100});
    expect(goal.line[0].y).toBeGreaterThan(goal.line.at(-1)!.y);
  });

  it('speaks in the account’s own unit',()=>{
    expect(finishedGoal(app({settings:{checkInWeekday:1,revision:1,weightUnit:'lb'} as AppState['settings']}),today))
      .toMatchObject({change:'+5.6 lb',facts:['8 weeks','0.7 lb a week'],ends:['165.3 lb','170.9 lb']});
  });

  it('draws no line for a start the device does not hold, and gives no pace for a held weight or a short phase',()=>{
    expect(finishedGoal(app({weights:climb.slice(20)}),today)).toMatchObject({line:[],ends:['75 kg','77.5 kg']});
    expect(finishedGoal(app({profile:{...bulk,goal:'maintain',targetWeightKg:75,goalRatePercent:0}}),today)!.facts).toEqual(['8 weeks']);
    expect(finishedGoal(app({profile:{...bulk,phaseStart:day(7),durationWeeks:1}}),today)!.facts).toEqual(['7 days']);
  });

  it('leaves out what it does not know, and says nothing while the goal runs',()=>{
    expect(finishedGoal(app({weights:[]}),today)).toMatchObject({change:null,line:[],ends:null});
    expect(finishedGoal(app({profile:{...bulk,durationWeeks:12},phaseDecisions:[]}),today)).toBeNull();
  });
});

describe('the daily calories each goal starts at',()=>{
  const basis={weights:climb,current:today,weightKg:77.5,expenditure:2800};
  const open:ProfileDraft={...bulk,goal:'',goalRatePercent:0,energyAdjustmentPercent:0};

  it('sets each at its usual pace from the maintenance learned so far',()=>{
    const calories=goalCalories(open,basis);
    expect(calories.maintain).toBe(2800);
    // Half a percent of about 77.4 kg a week down, a quarter of a percent up.
    expect(calories.lose).toBeGreaterThan(2365);expect(calories.lose).toBeLessThan(2380);
    expect(calories.gain).toBeGreaterThan(3005);expect(calories.gain).toBeLessThan(3020);
  });

  it('keeps the pace already set for the goal in the draft',()=>{
    const slow=goalCalories({...withGoal(open,'lose',basis),goalRatePercent:-.25},basis);
    expect(slow.lose).toBeGreaterThan(goalCalories(open,basis).lose!+150);
    expect(slow.gain).toBe(goalCalories(open,basis).gain);
  });

  it('names none where Coach would set none',()=>{
    for(const patch of [{medicalNutrition:true},{pregnancyOrBreastfeeding:true},{age:17}])
      expect(goalCalories({...open,...patch},basis)).toEqual({lose:null,maintain:null,gain:null});
    const under=goalCalories({...open,weightKg:58},{...basis,weights:[],weightKg:58,expenditure:2000});
    expect(under.lose).toBeNull();
    expect(under.gain).not.toBeNull();
  });

  it('starts a picked goal today from the weight the account goes by',()=>{
    expect(withGoal(open,'lose',basis)).toMatchObject({goal:'lose',goalRatePercent:-.5,phaseMode:'weight',phaseStart:today,phaseStartWeightKg:77.5,targetWeightKg:77.5});
    expect(withGoal(open,'maintain',basis)).toMatchObject({goalRatePercent:0,phaseMode:'duration',durationWeeks:8,targetWeightKg:null});
  });
});
