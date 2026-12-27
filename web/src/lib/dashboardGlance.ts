import type {GoalProgress,ProgressWeightPoint,UnitPreferences} from '../types';
import {number,inThisYear,readableDate,shortDate} from './format';
import {interpolateWeightTrend} from './progress';
import {displayWeight,weightLabel} from './units';
import type {WeekDay} from './weekNutrition';

/** A calorie column for one day: its height and its target's height, both as shares of the plot. */
export type GlanceBar={date:string;status:WeekDay['status'];height:number;target:number|null};

/** Room above the highest target, so a day past it still rises over the line. */
const HEADROOM=1.2;

/**
 * This week's calories on one scale. Days with nothing known keep no height: the gap says so, and nothing
 * reads as a guessed amount.
 */
export function weekBars(week:readonly WeekDay[]):GlanceBar[]{
  const targets=week.flatMap(day=>day.target.calories!=null&&day.target.calories>0?[day.target.calories]:[]);
  const intakes=week.flatMap(day=>day.intake.calories!=null?[day.intake.calories]:[]);
  const top=Math.max(targets.length?Math.max(...targets)*HEADROOM:0,...intakes,1);
  return week.map(day=>({
    date:day.date,
    status:day.status,
    height:(day.intake.calories??0)/top,
    target:day.target.calories!=null&&day.target.calories>0?day.target.calories/top:null,
  }));
}

/** The least the line spans, so a weight that barely moved looks steady. */
const MIN_SPAN_KG=1;

/** The trend as points in a 100 × 100 box, by date; empty until two days have a trend. */
export function trendLine(series:readonly ProgressWeightPoint[]):{x:number;y:number}[]{
  const points=interpolateWeightTrend(series).flatMap(point=>point.trendKg==null?[]:[{at:Date.parse(point.date),kg:point.trendKg}]);
  if(points.length<2)return [];
  const first=points[0].at,length=points.at(-1)!.at-first;
  const values=points.map(point=>point.kg);
  const middle=(Math.min(...values)+Math.max(...values))/2;
  const span=Math.max(MIN_SPAN_KG,Math.max(...values)-Math.min(...values));
  return points.map(point=>({x:100*(point.at-first)/length,y:50-100*(point.kg-middle)/span}));
}

/** The goal in one line: how much is left or when it ends, and how far along it is when that is known. */
export function goalLine(progress:GoalProgress,units:UnitPreferences):{text:string;percent:number|null}{
  const kg=(value:number|null|undefined)=>`${displayWeight(value,units.weight,1)} ${weightLabel(units.weight)}`;
  const percent=progress.percent??null;
  if(progress.complete)return {text:'Goal complete',percent:100};
  if(progress.durationReached||progress.scaleReached||progress.trendReached)return {text:'Goal reached',percent:100};
  if(progress.mode==='weight')return {text:progress.remaining==null?`Goal ${kg(progress.targetWeight)}`:`${kg(progress.remaining)} to goal`,percent};
  if(progress.phaseEnd)return {text:`Phase ends ${inThisYear(progress.phaseEnd)?shortDate(progress.phaseEnd):readableDate(progress.phaseEnd)}`,percent};
  if(progress.goal==='maintain'&&progress.targetWeight!=null)return {text:`Maintaining ${kg(progress.targetWeight)}`,percent:null};
  return {text:'Ongoing phase',percent:null};
}

export const wholePercent=(value:number)=>`${number(Math.floor(value+1e-6),0)}%`;
