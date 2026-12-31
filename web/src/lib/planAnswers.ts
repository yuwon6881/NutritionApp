import type {ProfileDraft,UnitPreferences} from '../types';
import {activityLevelInfo,closestActivityLevel} from './activityLevels';
import {allDaysEqual} from './coachPlanHelpers';
import {paceSentence} from './coachTargetSummary';
import {goalLabel} from './goalHistory';
import {displayHeight,displayWeight,weightLabel} from './units';

/** What each step of a plan is set to, in a few words. Empty where nothing is chosen yet. */
export function planAnswers({profile,weightKg,age,macroLabel,dailyCalories,units}:{
  profile:ProfileDraft;
  weightKg:number|null|undefined;
  age:number|string|null|undefined;
  macroLabel:string;
  /** Calories for each day of the week, once they are known. */
  dailyCalories?:readonly number[]|null;
  units:UnitPreferences;
}){
  const {goal,phaseMode,durationWeeks,targetWeightKg}=profile;
  const weight=(kg:number)=>`${displayWeight(kg,units.weight,1)} ${weightLabel(units.weight)}`;
  const facts=(values:(string|false|null|undefined)[])=>values.filter(Boolean).join(' · ');
  const paced=goal==='lose'||goal==='gain';
  const level=profile.activityLevel??(profile.activity>0?closestActivityLevel(profile):null);
  const timed=phaseMode==='duration';
  const target=goal&&targetWeightKg!=null?weight(targetWeightKg):'';
  return {
    body:facts([profile.weightKg>0&&weight(profile.weightKg),profile.heightCm>0&&displayHeight(profile.heightCm,units.height),age?`${age} yrs`:null]),
    activity:level?activityLevelInfo(level).label:'',
    goal:goal?goalLabel(goal):'',
    /** The weight to reach or hold, also when the goal ends by date. */
    target,
    'goal-details':goal?facts([(!timed||!paced)&&target,timed&&durationWeeks?`${durationWeeks} ${durationWeeks===1?'week':'weeks'}`:null]):'',
    pace:paced?paceSentence(profile.goalRatePercent??(goal==='lose'?-.5:.15),weightKg,units.weight).split(' · ')[0]:'',
    macros:macroLabel,
    distribution:dailyCalories?.length===7&&allDaysEqual([...dailyCalories])?'Same every day':'',
  };
}
