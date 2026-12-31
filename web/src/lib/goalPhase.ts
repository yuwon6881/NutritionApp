import type {WeightGoalMetric} from '../types';
import {goalWeighIns} from './goalProgress';
import {cleanTrend,type SignalPoint} from './weightSignal';

type GoalWeightPoint=SignalPoint&{deleted?:boolean};

/** The weight a new goal starts from: the one it will be measured by, so a phase opens with nothing gained or lost. */
export function resolveGoalStartWeight({
  fallbackKg,
  weights,
  trendSeed,
  metric,
  current
}:{
  fallbackKg:number;
  weights:readonly GoalWeightPoint[];
  trendSeed:readonly GoalWeightPoint[];
  metric:WeightGoalMetric;
  current:string;
}):number{
  const points=[...trendSeed,...weights]
    .filter(point=>!point.deleted&&point.date<=current&&Number.isFinite(point.kg))
    .sort((left,right)=>left.date.localeCompare(right.date));
  if(!points.length)return fallbackKg;
  return goalWeighIns(points,current)[metric].at(-1)?.kg??points.at(-1)!.kg;
}

/**
 * The weight a new maintenance phase offers to hold. Coach compares the range with the trend, so starting from one
 * scale reading a kilogram off it would open the phase outside its own range and start a correction at once.
 */
export function resolveMaintenanceWeight(weights:readonly SignalPoint[],current:string,fallbackKg:number):number{
  const kg=cleanTrend(weights.filter(point=>point.date<=current),current).at(-1)?.kg;
  return kg==null?fallbackKg:Math.round(kg*10)/10;
}

export function goalWeightBounds(goal:string,startKg:number,heightCm?:number){
  const start=Math.min(Math.max(startKg,20),400);
  const bmiFloor=heightCm&&heightCm>0?18.5*Math.pow(heightCm/100,2):20;
  if(goal==='lose')return {min:Math.min(start,Math.ceil(Math.max(20,start*0.8,bmiFloor)*10)/10),max:start};
  if(goal==='gain')return {min:start,max:Math.max(start,Math.floor(Math.min(400,start*1.2)*10)/10)};
  return {min:20,max:400};
}

export function phaseEndDate(start:string,durationWeeks:number){
  return new Date(Date.parse(start)+durationWeeks*7*86400000).toISOString().slice(0,10);
}
