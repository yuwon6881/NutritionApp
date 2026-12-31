import type {GoalProgress,UnitPreferences,WeightGoalMetric,WeightUnit} from '../types';
import {nearDate,plural} from './format';
import {goalOutcome} from './goalDecision';
import {goalLabel} from './goalHistory';
import {displayWeight,weightLabel} from './units';
import {plainPercent,weeklyPaceMass,weeklyPaceText} from './coachPlanHelpers';

export type EnergyGap={kcal:number;direction:'below'|'above'|'at'};

/**
 * How far the daily target sits from maintenance. Null when either figure is unknown,
 * so a missing expenditure never reads as a zero gap.
 */
export function energyGap(calories:number|null|undefined,expenditure:number|null|undefined):EnergyGap|null{
  if(calories==null||expenditure==null||!Number.isFinite(calories)||!Number.isFinite(expenditure))return null;
  const kcal=Math.round(Math.abs(expenditure-calories));
  if(kcal===0)return {kcal:0,direction:'at'};
  return {kcal,direction:calories<expenditure?'below':'above'};
}

/** Protein per kilogram of body weight to one decimal; null when either figure is unusable. */
export function proteinPerKg(proteinGrams:number|null|undefined,weightKg:number|null|undefined):number|null{
  if(proteinGrams==null||weightKg==null||!Number.isFinite(proteinGrams)||!Number.isFinite(weightKg)||weightKg<=0)return null;
  return Math.round(proteinGrams/weightKg*10)/10;
}

/** The weekly rate in plain words, the weight first, e.g. "0.3 kg a week · 0.5% of body weight". */
export function paceSentence(percent:number,weightKg:number|null|undefined,unit:WeightUnit):string{
  const share=`${plainPercent(Math.abs(percent))} of body weight`;
  const pace=weeklyPaceText(weeklyPaceMass(percent,weightKg),unit);
  return pace?`${pace} · ${share}`:`${share} a week`;
}

/** One sentence naming what the plan is working toward, from the merged goal progress. */
export function planHeadline(progress:GoalProgress|null,goal:string,units:UnitPreferences,metric:WeightGoalMetric='scale'):string{
  const name=goalLabel(goal||'maintain');
  if(!progress)return name;
  const outcome=goalOutcome({...progress,goal:progress.goal??goal},metric);
  if(outcome)return outcome;
  if(progress.weighInsToConfirm)return `At target · ${plural(progress.weighInsToConfirm,'more weigh-in')} to confirm`;
  if(progress.mode==='weight'&&progress.remaining!=null&&progress.remaining>0){
    const verb=(progress.goal??goal)==='gain'?'Gain':'Lose';
    const left=`${verb} ${displayWeight(progress.remaining,units.weight,1)} ${weightLabel(units.weight)}`;
    if(progress.optimisticFinish)return `${left} · Best-case finish ${nearDate(progress.optimisticFinish)}`;
    return progress.estimatedFinish?`${left} by ${nearDate(progress.estimatedFinish)}`:left;
  }
  const holding=progress.goal==='maintain'&&progress.targetWeight!=null
    ?`Maintain ${displayWeight(progress.targetWeight,units.weight,1)} ${weightLabel(units.weight)}`:name;
  if(progress.mode==='duration'&&progress.phaseEnd)return `${holding} until ${nearDate(progress.phaseEnd)}`;
  if(progress.goal==='maintain')return holding;
  return name;
}
