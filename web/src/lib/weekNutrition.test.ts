import {describe,expect,it} from 'vitest';
import type {AppState,Day,Entry,Plan} from '../types';
import {dayFiber,macroRemainingText,resolveWeekSelection,targetShare,WEEK_AVERAGE,weekAverage,weekNutrition} from './weekNutrition';

const entry=(date:string,calories:number,macros:Partial<Pick<Entry,'protein'|'carbs'|'fat'>>={},deleted=false)=>
  ({id:`e-${date}-${calories}`,revision:0,deleted,date,name:'Oats',calories,protein:10,carbs:50,fat:5,quantity:1,unit:'serving',...macros}) as Entry;
const day=(date:string,overrides:Partial<Day>)=>({id:`d-${date}`,revision:0,deleted:false,date,status:'incomplete',...overrides}) as Day;
const plan=(date:string)=>({id:'p',revision:1,deleted:false,date,inputRevision:1,profileRevision:1,
  resultJson:JSON.stringify({eligible:true,adaptive:false,calories:2000,expenditure:2200,protein:150,carbs:200,fat:60,explanation:'',version:'2.0.0'})}) as Plan;

function state(overrides:Partial<AppState>={}):AppState{
  return {id:'u',displayName:'u',revision:0,profileRevision:0,foods:[],profile:null,plans:[plan('2026-09-01')],
    start:'2026-09-01',end:'2026-09-30',entries:[],weights:[],days:[],...overrides} as AppState;
}

describe('week nutrition',()=>{
  // 2026-09-10 is a Thursday; the seven days ending on it start on Friday 4th.
  const current='2026-09-10';
  const dayOf=(week:ReturnType<typeof weekNutrition>,date:string)=>week.find(item=>item.date===date)!;

  it('covers the last six days and today, with known, missing and open days',()=>{
    const week=weekNutrition(state({
      entries:[entry('2026-09-07',1800),entry('2026-09-07',200,{},true)],
      days:[day('2026-09-08',{status:'fasting'}),day('2026-09-09',{status:'not_logged'})],
    }),current);
    expect(week.map(item=>item.date)).toEqual(['2026-09-04','2026-09-05','2026-09-06','2026-09-07','2026-09-08','2026-09-09','2026-09-10']);
    expect(week.map(item=>item.status)).toEqual(['missing','missing','missing','known','known','missing','known']);
    expect(week[3].intake).toEqual({calories:1800,protein:10,carbs:50,fat:5});
    // A fasting day is an explicit zero; a not-logging day stays unknown, never zero.
    expect(week[4].intake.calories).toBe(0);
    expect(week[5].intake.calories).toBeNull();
    // Today with nothing yet logged is an open zero.
    expect(week[6].intake.calories).toBe(0);
    expect(week[0].target).toEqual({calories:2000,protein:150,carbs:200,fat:60});
  });

  it('moves on with each day, so a Monday still shows the six days before it',()=>{
    const monday='2026-09-14';
    const entries=['2026-09-08','2026-09-09','2026-09-12','2026-09-13'].map(date=>entry(date,2000));
    const week=weekNutrition(state({entries}),monday);
    expect(week.at(0)!.date).toBe('2026-09-08');
    expect(week.at(-1)!.date).toBe(monday);
    expect(weekAverage(week,monday)).toMatchObject({days:4,intake:{calories:2000}});
    // On Tuesday the 8th has left the window and the 14th is a finished day.
    expect(weekNutrition(state({entries}),'2026-09-15').map(item=>item.date)).toEqual([...week.map(item=>item.date).slice(1),'2026-09-15']);
  });

  it('keeps unknown nutrients unknown and sums reported values',()=>{
    const monday=dayOf(weekNutrition(state({entries:[entry('2026-09-07',500,{protein:null}),entry('2026-09-07',300,{protein:20,fat:null,carbs:null}),entry('2026-09-07',100,{fat:null,carbs:null})]}),current),'2026-09-07');
    expect(monday.intake.protein).toBe(30);
    expect(monday.intake.fat).toBe(5);
    const only=dayOf(weekNutrition(state({entries:[entry('2026-09-07',500,{protein:null})]}),current),'2026-09-07');
    expect(only.intake.protein).toBeNull();
  });

  it('leaves dates off the device unknown',()=>{
    const week=weekNutrition(state({start:'2026-09-08',entries:[entry('2026-09-08',1500,{protein:90,carbs:null,fat:40})]}),current);
    expect(dayOf(week,'2026-09-07').status).toBe('unknown');
    expect(dayOf(week,'2026-09-08')).toMatchObject({status:'known',intake:{calories:1500,protein:90,carbs:null,fat:40}});
  });

  it('includes Quick Add calories without turning missing macros into zero',()=>{
    const date='2026-09-07';
    const quick={...entry(date,200,{protein:null,carbs:null,fat:null}),source:'Quick add'};
    const mixed=dayOf(weekNutrition(state({entries:[quick,entry(date,300)]}),current),date);
    expect(mixed.intake).toEqual({calories:500,protein:10,carbs:50,fat:5});
    const only=dayOf(weekNutrition(state({entries:[quick]}),current),date);
    expect(only.intake).toEqual({calories:200,protein:null,carbs:null,fat:null});
  });

  it('has no targets before the first accepted plan',()=>{
    const week=weekNutrition(state({plans:[plan('2026-09-08')],entries:[entry('2026-09-07',900)]}),current);
    const monday=dayOf(week,'2026-09-07'),tuesday=dayOf(week,'2026-09-08');
    expect(monday.target).toEqual({calories:null,protein:null,carbs:null,fat:null});
    expect(tuesday.target.calories).toBe(2000);
  });

  it('hides calorie targets that a due check-in may change',()=>{
    const week=weekNutrition(state({entries:[entry('2026-09-07',1800),entry('2026-09-10',400)]}),current,current);
    expect(dayOf(week,'2026-09-09').target.calories).toBe(2000);
    expect(week[6].target).toEqual({calories:null,protein:150,carbs:200,fat:60});
  });

  it('averages past days with intake evidence and leaves today out',()=>{
    const week=weekNutrition(state({entries:[entry('2026-09-07',1800),entry('2026-09-08',2200),entry('2026-09-10',400)]}),current);
    const average=weekAverage(week,current);
    expect(average.days).toBe(2);
    expect(average.intake.calories).toBe(2000);
    expect(average.target.calories).toBe(2000);
    expect(weekAverage(weekNutrition(state(),'2026-09-07'),'2026-09-07')).toMatchObject({days:0,intake:{calories:null}});
  });

  it('caps target shares and keeps unknown shares unknown',()=>{
    expect(targetShare(500,2000)).toBe(.25);
    expect(targetShare(2500,2000)).toBe(1);
    expect(targetShare(null,2000)).toBeNull();
    expect(targetShare(500,null)).toBeNull();
    expect(targetShare(500,0)).toBeNull();
  });
});

describe('week selection',()=>{
  const thursday='2026-09-10';
  const mondayAfter='2026-09-14';
  const weekOf=(current:string)=>weekNutrition(state(),current);

  it('follows today until the person picks something else',()=>{
    expect(resolveWeekSelection(null,weekOf(thursday),thursday)).toBe(thursday);
    expect(resolveWeekSelection(null,weekOf('2026-09-11'),'2026-09-11')).toBe('2026-09-11');
  });

  it('keeps an explicit day or the average while they remain in the window',()=>{
    expect(resolveWeekSelection('2026-09-08',weekOf('2026-09-11'),'2026-09-11')).toBe('2026-09-08');
    expect(resolveWeekSelection(WEEK_AVERAGE,weekOf(thursday),thursday)).toBe(WEEK_AVERAGE);
  });

  it('falls back to today once the chosen day has left the window',()=>{
    expect(resolveWeekSelection('2026-09-13',weekOf(mondayAfter),mondayAfter)).toBe('2026-09-13');
    const selection=resolveWeekSelection('2026-09-07',weekOf(mondayAfter),mondayAfter);
    expect(selection).toBe(mondayAfter);
    expect(weekOf(mondayAfter).some(item=>item.date===selection)).toBe(true);
  });
});

describe('fiber and remaining macro helpers',()=>{
  it('sums daily fiber honestly without penalizing missing entries',()=>{
    const quick={...entry('2026-10-01',200,{protein:null,carbs:null,fat:null}),fiber:null,source:'Quick add'};
    const noFiber={...entry('2026-10-01',300),fiber:null};
    const withFiber={...entry('2026-10-01',400),fiber:9.6};

    expect(dayFiber([noFiber],undefined)).toBeNull();
    expect(dayFiber([quick,withFiber],undefined)).toBe(9.6);
    expect(dayFiber([noFiber,withFiber],undefined)).toBe(9.6);
    expect(dayFiber([],day('2026-10-01',{status:'fasting'}))).toBe(0);
  });

  it('formats remaining, on-target, over-target, and unknown targets honestly',()=>{
    expect(macroRemainingText(110,150)).toBe('40 g left');
    expect(macroRemainingText(150,150)).toBe('On target');
    expect(macroRemainingText(165.4,150)).toBe('15 g over');
    expect(macroRemainingText(null,150)).toBeNull();
    expect(macroRemainingText(50,null)).toBeNull();
    expect(macroRemainingText(50,undefined)).toBeNull();
    expect(macroRemainingText(50,0)).toBe('50 g over');
  });
});
