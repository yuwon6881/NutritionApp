import type {GoalProgress,ProgressWeightPoint,UnitPreferences} from '../types';
import {number,inThisYear,readableDate,shortDate} from './format';
import {interpolateWeightTrend} from './progress';
import {displayWeight,signedWeight,weightLabel} from './units';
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

/** Dated values as points in a 100 × 100 box, higher values higher; empty until there are two dates. */
export function sparkline(points:readonly {date:string;value:number}[],minSpan:number):{x:number;y:number}[]{
  if(points.length<2)return [];
  const at=points.map(point=>Date.parse(point.date));
  const values=points.map(point=>point.value);
  const lowest=Math.min(...values),highest=Math.max(...values);
  const span=Math.max(minSpan,highest-lowest);
  return points.map((point,index)=>({
    x:100*(at[index]-at[0])/(at.at(-1)!-at[0]),
    y:50-100*(point.value-(lowest+highest)/2)/span,
  }));
}

/** The weight trend as a sparkline. */
export function trendLine(series:readonly ProgressWeightPoint[]):{x:number;y:number}[]{
  return sparkline(interpolateWeightTrend(series).flatMap(point=>point.trendKg==null?[]:[{date:point.date,value:point.trendKg}]),MIN_SPAN_KG);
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

export type GoalGlance={
  /** The figure that leads: what is left, the date a phase ends, or a state in words. */
  figure:string;
  unit:string;
  percent:number|null;
  /** Both ends of the bar, named. */
  ends:readonly [string,string]|null;
  facts:readonly {label:string;value:string}[];
};

/** The goal as a small card: the same standing as `goalLine`, with its ends, pace and finish. */
export function goalGlance(progress:GoalProgress,units:UnitPreferences):GoalGlance{
  const unit=weightLabel(units.weight);
  const kg=(value:number|null|undefined)=>`${displayWeight(value,units.weight,1)} ${unit}`;
  const day=(date:string)=>inThisYear(date)?shortDate(date):readableDate(date);
  const {text,percent}=goalLine(progress,units);
  const facts=[
    ...(progress.weeklyChange!=null?[{label:'Per week',value:`${signedWeight(progress.weeklyChange,units.weight)} ${unit}`}]:[]),
  ];
  const reached=progress.complete||progress.durationReached||progress.scaleReached||progress.trendReached;
  if(progress.mode==='weight'){
    const ends=progress.startWeight!=null&&progress.targetWeight!=null?[`Start ${kg(progress.startWeight)}`,`Target ${kg(progress.targetWeight)}`] as const:null;
    if(reached)return {figure:text,unit:'',percent,ends,facts};
    const finish=progress.optimisticFinish??progress.estimatedFinish;
    return {
      figure:displayWeight(progress.remaining??progress.targetWeight,units.weight,1),unit:progress.remaining==null?`${unit} goal`:`${unit} to go`,percent,ends,
      facts:[...facts,...(finish?[{label:progress.optimisticFinish?'Best-case finish':'Finish',value:day(finish)}]:[])],
    };
  }
  if(!reached&&progress.phaseEnd)return {figure:day(progress.phaseEnd),unit:'phase ends',percent,ends:null,facts};
  if(!reached&&progress.goal==='maintain'&&progress.targetWeight!=null)return {
    figure:displayWeight(progress.targetWeight,units.weight,1),unit:`${unit} to hold`,percent:null,ends:null,
    facts:[...(progress.trendWeight!=null?[{label:'Trend weight',value:kg(progress.trendWeight)}]:[]),...facts],
  };
  return {figure:text,unit:'',percent,ends:null,facts};
}
