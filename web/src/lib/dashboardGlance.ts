import type {GoalProgress,ProgressWeightPoint,UnitPreferences,WeightGoalMetric} from '../types';
import {steppedPath} from './barChart';
import {nearDate,number,plural} from './format';
import {goalOutcome} from './goalDecision';
import {goalWeight} from './goalProgress';
import {maintenanceStanding,standingLabel} from './maintenanceGoal';
import {interpolateWeightTrend} from './progress';
import {displayWeight,signedWeight,weightChange,weightLabel} from './units';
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

/** A week of steps on one scale, with the daily average as the line across it. A day without a count keeps no height. */
export function stepBars(days:readonly {date:string;count:number|null}[],average:number|null):GlanceBar[]{
  const top=Math.max(1,...days.map(day=>day.count??0));
  return days.map(({date,count})=>({date,status:count==null?'missing':'known',height:(count??0)/top,target:average?average/top:null}));
}

/**
 * The targets as one line over the columns, in a box one wide per day and 100 high. It is level through a day and steps
 * straight up or down between two days where the target changed; a day without a target leaves a gap.
 */
export function targetLine(days:readonly {target?:number|null}[]):string{
  return steppedPath(days.map(day=>day.target??null),1,target=>100*(1-target));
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
export function goalLine(progress:GoalProgress,units:UnitPreferences,metric:WeightGoalMetric='scale'):{text:string;percent:number|null}{
  const kg=(value:number|null|undefined)=>`${displayWeight(value,units.weight,1)} ${weightLabel(units.weight)}`;
  const percent=progress.percent??null;
  const outcome=goalOutcome(progress,metric);
  if(outcome)return {text:outcome,percent:100};
  if(progress.weighInsToConfirm)return {text:`At target, ${plural(progress.weighInsToConfirm,'more weigh-in')} to confirm`,percent};
  if(progress.mode==='weight')return {text:progress.remaining==null?`Goal ${kg(progress.targetWeight)}`:`${kg(progress.remaining)} to goal`,percent};
  // Holding a weight is about staying in range, so the time through the phase is not its progress.
  if(progress.goal==='maintain'&&progress.targetWeight!=null){
    const standing=maintenanceStanding(progress.targetWeight,progress.trendWeight);
    return {text:[`Maintaining ${kg(progress.targetWeight)}`,
      ...(standing.state==='unknown'?[]:[standingLabel(standing,units).replace(/^[A-Z]/,first=>first.toLowerCase())]),
      ...(progress.phaseEnd?[`phase ends ${nearDate(progress.phaseEnd)}`]:[])].join(', '),percent:null};
  }
  if(progress.phaseEnd)return {text:`Phase ends ${nearDate(progress.phaseEnd)}`,percent};
  return {text:'Ongoing phase',percent:null};
}

export const wholePercent=(value:number)=>`${number(Math.floor(value+1e-6),0)}%`;

export type GoalGlance={
  /** The figure that leads: what is left of the weight or the time, the weight to hold, or a state in words. */
  figure:string;
  unit:string;
  percent:number|null;
  /** Both ends of the bar, named. */
  ends:readonly [string,string]|null;
  /** The maintenance range, its edges and the trend's place in it. */
  range?:{position:number|null;out:boolean;low:string;high:string;label:string};
  facts:readonly {label:string;value:string}[];
};

const daysBetween=(from:string,to:string)=>Math.max(0,Math.round((Date.parse(to)-Date.parse(from))/86400000));

/** A phase's length in the unit a person would say it in. */
const lengthText=(days:number)=>days<14?plural(days,'day'):plural(Math.round(days/7),'week');

/** What came of a goal so far: the change since its start, and once it is over the day it ended and how long it took. */
export function goalResult(progress:GoalProgress,units:UnitPreferences,{current,phaseStart,endedOn,metric='scale'}:{current:string;phaseStart?:string|null;endedOn?:string|null;metric?:WeightGoalMetric}):{changeKg:number|null;change:string|null;until:string;length:string|null}{
  const now=goalWeight(progress,metric);
  const start=progress.startWeight;
  const known=now!=null&&start!=null;
  const until=(progress.mode==='duration'?progress.phaseEnd:null)??endedOn??progress.reachedOn??current;
  const days=phaseStart?daysBetween(phaseStart,until):0;
  return {changeKg:known?now-start:null,change:known?`${weightChange(start,now,units.weight)} ${weightLabel(units.weight)}`:null,until,length:days>0?lengthText(days):null};
}

/**
 * The goal as a small card: the same standing as `goalLine`, with its pace, finish and ends. One that is over tells
 * what came of it instead: the change since the start, and how long it took.
 */
export function goalGlance(progress:GoalProgress,units:UnitPreferences,{current,phaseStart,endedOn,weeklyPaceKg,metric='scale'}:{current:string;phaseStart?:string|null;endedOn?:string|null;weeklyPaceKg?:number|null;metric?:WeightGoalMetric}):GoalGlance{
  const unit=weightLabel(units.weight);
  const kg=(value:number|null|undefined)=>`${displayWeight(value,units.weight,1)} ${unit}`;
  const {text,percent}=goalLine(progress,units,metric);
  const {change,length}=goalResult(progress,units,{current,phaseStart,endedOn,metric});
  const sinceStart=change?[{label:'Since start',value:change}]:[];
  if(goalOutcome(progress,metric)){
    const ends=progress.mode==='weight'
      ?progress.startWeight!=null&&progress.targetWeight!=null?[`Start ${kg(progress.startWeight)}`,`Target ${kg(progress.targetWeight)}`] as const:null
      :phaseStart&&progress.phaseEnd?[`Started ${nearDate(phaseStart)}`,`Ended ${nearDate(progress.phaseEnd)}`] as const:null;
    return {figure:text,unit:'',percent,ends,facts:[...sinceStart,...(length?[{label:'Length',value:length}]:[])]};
  }
  const facts=[
    // The scale is there already, so the weight that still has to follow it is named.
    ...(metric==='trend'&&progress.scaleReached&&progress.trendWeight!=null?[{label:'Trend weight',value:kg(progress.trendWeight)}]:[]),
    ...(progress.weeklyChange!=null?[{label:'Per week',value:`${signedWeight(progress.weeklyChange,units.weight)} ${unit}`}]:[]),
  ];
  if(progress.mode==='weight'){
    const ends=progress.startWeight!=null&&progress.targetWeight!=null?[`Start ${kg(progress.startWeight)}`,`Target ${kg(progress.targetWeight)}`] as const:null;
    // There, but not confirmed: what is missing takes the place of what is left and when.
    if(progress.weighInsToConfirm)return {figure:'At target',unit:'',percent,ends,facts:[...facts,{label:'To confirm',value:plural(progress.weighInsToConfirm,'weigh-in')}]};
    const finish=progress.optimisticFinish??progress.estimatedFinish;
    return {
      figure:displayWeight(progress.remaining??progress.targetWeight,units.weight,1),unit:progress.remaining==null?`${unit} goal`:`${unit} to go`,percent,ends,
      facts:[...facts,...(finish?[{label:progress.optimisticFinish?'Best-case finish':'Finish',value:nearDate(finish)}]:[])],
    };
  }
  if(progress.goal==='maintain'&&progress.targetWeight!=null){
    const standing=maintenanceStanding(progress.targetWeight,progress.trendWeight);
    return {
      figure:displayWeight(progress.targetWeight,units.weight,1),unit:`${unit} to hold`,percent:null,ends:null,
      range:{position:standing.position,out:standing.offKg>0,low:kg(standing.lowKg),high:kg(standing.highKg),label:standingLabel(standing,units)},
      facts:[...(progress.trendWeight!=null?[{label:'Trend weight',value:kg(progress.trendWeight)}]:[]),...facts,
        ...(progress.phaseEnd?[{label:'Phase ends',value:nearDate(progress.phaseEnd)}]:[])],
    };
  }
  if(progress.phaseEnd){
    const left=daysBetween(current,progress.phaseEnd);
    return {
      figure:number(left,0),unit:left===1?'day left':'days left',percent,
      ends:phaseStart?[`Started ${nearDate(phaseStart)}`,`Ends ${nearDate(progress.phaseEnd)}`]:['',`Ends ${nearDate(progress.phaseEnd)}`],
      facts:[
        ...sinceStart,
        ...(weeklyPaceKg?[{label:'Planned pace',value:`${signedWeight(weeklyPaceKg,units.weight)} ${unit} a week`}]:[]),
        ...facts],
    };
  }
  return {figure:text,unit:'',percent,ends:null,facts};
}
