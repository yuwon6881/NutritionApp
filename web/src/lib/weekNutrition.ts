import type {AppState,Day,Entry} from '../types';
import {calendarTarget} from './calendarProgress';
import {planForDate,targetsForDate} from './dailyTargets';
import {number} from './format';
import {shiftIsoDate} from './loggingCalendar';

export type WeekNutrient='calories'|'protein'|'carbs'|'fat';
export const WEEK_NUTRIENTS:readonly WeekNutrient[]=['calories','protein','carbs','fat'];

type Amounts=Record<WeekNutrient,number|null>;

/**
 * `known` days carry intake evidence (food, a fasting day, or today so far); `missing` past
 * days have no food and no fasting decision, so their intake stays unknown rather than zero.
 * `unknown` days are outside the range this device holds.
 */
export type WeekDayStatus='known'|'missing'|'unknown';

export interface WeekDay {
  date:string;
  status:WeekDayStatus;
  intake:Amounts;
  target:Amounts;
}

export interface WeekAverage {
  /** Finished days of the week shown with intake evidence; today is still open and is left out. */
  days:number;
  intake:Amounts;
  target:Amounts;
}

const none=():Amounts=>({calories:null,protein:null,carbs:null,fat:null});

/**
 * One date's logged intake: a known zero on a fasting day, otherwise the sum of entries. A nutrient
 * no entry reports stays null.
 */
export function dayIntake(entries:Entry[],day:Day|undefined){
  const intake=none();
  if(!entries.length){
    if(day?.status!=='fasting')return {intake,evidence:false};
    for(const key of WEEK_NUTRIENTS)intake[key]=0;
    return {intake,evidence:true};
  }
  intake.calories=entries.reduce((sum,entry)=>sum+entry.calories,0);
  for(const key of ['protein','carbs','fat'] as const){
    const known=entries.filter(entry=>entry[key]!=null);
    intake[key]=known.length?known.reduce((sum,entry)=>sum+entry[key]!,0):null;
  }
  return {intake,evidence:true};
}

/** Daily dietary fiber summary, keeping fasting zero and unreported totals null. */
export function dayFiber(entries:readonly Entry[],day:Day|undefined):number|null{
  if(!entries.length){
    return day?.status==='fasting'?0:null;
  }
  const known=entries.filter(entry=>entry.fiber!=null);
  return known.length?known.reduce((sum,entry)=>sum+entry.fiber!,0):null;
}

/** Remaining or over grams for a macro target; null when logged amount or target is unknown. */
export function macroRemainingText(value:number|null|undefined,target:number|null|undefined):string|null{
  if(value==null||target==null||!Number.isFinite(value)||!Number.isFinite(target))return null;
  const difference=target-value;
  if(Math.abs(difference)<0.5)return 'On target';
  return `${number(Math.abs(difference))} g ${difference>0?'left':'over'}`;
}

/** A date's accepted targets, or nothing before the first accepted plan. */
function dayTargets(state:AppState,date:string):Amounts{
  if(calendarTarget(state,date)==null)return none();
  return targetsForDate(planForDate(state,date),date);
}

/** Today and the six days before it, oldest first: the one window every "Last 7 days" figure and chart uses. */
export const lastSevenDays=(current:string):string[]=>Array.from({length:7},(_,index)=>shiftIsoDate(current,index-6));

/**
 * The last seven days ending `current`, oldest first, with each day's logged intake against its targets. The
 * window moves on with the person's own day, so a Monday shows the week before it rather than six empty days.
 * While a check-in is due, calorie targets from `targetsPendingFrom` on may change, so they stay
 * unknown, as on the Dashboard energy card; macro targets stay shown, as on its macro card.
 */
export function weekNutrition(state:AppState,current:string,targetsPendingFrom?:string):WeekDay[]{
  const entries=state.entries.filter(entry=>!entry.deleted);
  const days=state.days.filter(day=>!day.deleted);
  return lastSevenDays(current).map(date=>{
    const target=dayTargets(state,date);
    if(targetsPendingFrom&&date>=targetsPendingFrom)target.calories=null;
    if(date<state.start||date>state.end)return {date,status:'unknown',intake:none(),target};
    const {intake,evidence}=dayIntake(entries.filter(entry=>entry.date===date),days.find(day=>day.date===date));
    // Today is still open: nothing logged yet is a known zero, not a missed day.
    if(!evidence&&date===current)return {date,status:'known',intake:{calories:0,protein:0,carbs:0,fat:0},target};
    return {date,status:evidence?'known':'missing',intake,target};
  });
}

/** Average intake and target over the finished days with intake evidence. */
export function weekAverage(week:WeekDay[],current:string):WeekAverage{
  const counted=week.filter(day=>day.status==='known'&&day.date<current);
  const mean=(values:(number|null)[])=>{
    const known=values.filter((value):value is number=>value!=null);
    return known.length===values.length&&known.length?known.reduce((sum,value)=>sum+value,0)/known.length:null;
  };
  const intake=none(),target=none();
  for(const key of WEEK_NUTRIENTS){
    intake[key]=mean(counted.map(day=>day.intake[key]));
    target[key]=mean(counted.map(day=>day.target[key]));
  }
  return {days:counted.length,intake,target};
}

/** Share of a target reached, capped at one; null when either side is unknown. */
export function targetShare(intake:number|null,target:number|null):number|null{
  if(intake==null||target==null||!Number.isFinite(intake)||!Number.isFinite(target)||target<=0)return null;
  return Math.max(0,Math.min(intake/target,1));
}

/** The week card's selection that shows the average of past logged days instead of one day. */
export const WEEK_AVERAGE='week';

/**
 * What the week card shows: the average when chosen, the person's own pick while it is still one
 * of the days shown, otherwise today. A pick that has left the window at midnight or no
 * pick at all follows today, so the card never shows a selection that matches no day.
 */
export function resolveWeekSelection(choice:string|null,week:WeekDay[],current:string):string{
  if(choice===WEEK_AVERAGE)return WEEK_AVERAGE;
  return choice!==null&&week.some(day=>day.date===choice)?choice:current;
}
