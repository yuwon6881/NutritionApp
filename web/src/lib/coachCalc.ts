import type {ProfileDraft} from '../types';
import {ageOn} from './age';
import {activityFields} from './activityLevels';
import {macroKeys,normalise,splitFromGrams,type MacroSplit} from './macros';
import {allocateWeeklyCalories} from './dailyTargets';
import {maintenanceRate} from './maintenanceGoal';

export function calculateResting(p:Pick<ProfileDraft,'age'|'heightCm'|'weightKg'|'sex'>):number{
  if(!p.age||!p.heightCm||!p.weightKg||!p.sex)return 0;
  return 10*p.weightKg+6.25*p.heightCm-5*p.age+(p.sex==='male'?5:-161);
}

/** Mirrors the server: a stored date of birth is authoritative, so age follows the calendar. */
export function profileAge(p:Pick<ProfileDraft,'age'|'dateOfBirth'>,current:string):number{
  return ageOn(p.dateOfBirth,current)??p.age??0;
}

export function estimateExpenditure(p:ProfileDraft,acceptedExpenditure?:number|null):number{
  if(acceptedExpenditure!=null&&acceptedExpenditure>0)return acceptedExpenditure;
  if(p.maintenance!=null&&p.maintenance>0)return p.maintenance;
  const resting=calculateResting(p);
  const activity=p.activityLevel?activityFields(p.activityLevel).activity:p.activity>0?p.activity:1.2;
  return resting>0?resting*activity:0;
}

export const storedSplit=(p:ProfileDraft):MacroSplit|null=>
  p.proteinPercent!=null&&p.carbsPercent!=null&&p.fatPercent!=null
    ?normalise({protein:p.proteinPercent,carbs:p.carbsPercent,fat:p.fatPercent})
    :null;

/** Mirrors the server's blocked-macro wording: only a configured protein override is worth reviewing. */
export const carbsBlockedMessage=(p:Pick<ProfileDraft,'proteinGrams'>)=>p.proteinGrams==null
  ?'Protein and fat for your body weight exceed the calorie target. Choose a gentler pace or a higher calorie target.'
  :'Protein and fat exceed the calorie target. Review your protein override.';

export interface LivePaceResult{
  resting:number;
  expenditure:number;
  change:number;
  target:number;
  safetyFloor:number;
  isFloored:boolean;
  carbsBlocked:boolean;
  rawChange:number;
  protein:number;
  fat:number;
  carbs:number;
  split:MacroSplit|null;
  goalRatePercent:number;
  weeklyCalories:number;
  dailyCalories:number[];
}

export interface PaceStatus {
  label: string;
  tone: 'gentle' | 'recommended' | 'aggressive' | 'floored';
  hint: string;
}

export function getPaceStatus(
  goal: string,
  rate: number,
  isFloored: boolean,
  energyUnit: 'kcal' | 'kj' = 'kcal',
  expenditure?: number,
  target?: number
): PaceStatus {
  const absRate = Math.abs(rate);
  if (goal === 'lose') {
    if (absRate > 1.0) {
      return {
        label: 'Aggressive',
        tone: 'aggressive',
        hint: `Aggressive pace (${absRate.toFixed(3)}% / week): Higher risk of muscle loss and fatigue.`,
      };
    }
    if (absRate < 0.5) {
      return {
        label: 'Gentle',
        tone: 'gentle',
        hint: 'Gentle pace (<0.5% / week): Slower fat loss, but easiest adherence, minimal hunger, and highest training energy retention.',
      };
    }
    return {
      label: 'Recommended',
      tone: 'recommended',
      hint: 'Recommended sustainable pace (0.5–1.0% / week): Optimal balance of steady fat loss and lean muscle mass preservation.',
    };
  }

  if (goal === 'gain') {
    // Bands follow lean-bulk guidance of about 0.25–0.5% bodyweight a week (Iraki et al. 2019).
    if (absRate > 0.5 + 1e-9) {
      return {
        label: 'Aggressive',
        tone: 'aggressive',
        hint: 'Fast gain (above 0.5% / week): Faster weight gain, but more of it is likely to be fat rather than muscle.',
      };
    }
    if (absRate < 0.10) {
      return {
        label: 'Minimal',
        tone: 'gentle',
        hint: 'Minimal surplus (below 0.10% / week): Very little fat gain, but weight and muscle may barely change.',
      };
    }
    if (absRate < 0.25 - 1e-9) {
      return {
        label: 'Conservative',
        tone: 'gentle',
        hint: 'Conservative lean bulk (0.10–0.25% / week): Suits experienced lifters who gain muscle slowly; keeps fat gain low.',
      };
    }
    return {
      label: 'Recommended',
      tone: 'recommended',
      hint: 'Recommended lean bulk (0.25–0.5% / week): Enough surplus to support muscle gain from training while limiting fat gain. Newer lifters can use the upper end.',
    };
  }

  return {
    label: 'Maintenance',
    tone: 'recommended',
    hint: 'Coach uses your trend weight to stay near your maintenance weight.',
  };
}

export function calculateLivePace(
  p:ProfileDraft,
  percentOverride?:number,
  acceptedExpenditure?:number|null,
  current?:string,
  maintenanceTrend:number|null=null
):LivePaceResult{
  const age=current?profileAge(p,current):p.age;
  const resting=calculateResting({...p,age});
  const expenditure=estimateExpenditure({...p,age},acceptedExpenditure);
  const goal=p.goal||'maintain';
  const legacyPercent=percentOverride??p.energyAdjustmentPercent;
  const goalRate=goal==='maintain'?maintenanceRate(p,maintenanceTrend):p.goalRatePercent??(goal==='lose'?-0.5:0.15);
  // Without a stored pace or adjustment the server caps the change by bodyweight, so the preview does too.
  const rawChange=goal==='maintain'?(maintenanceTrend??p.weightKg)*goalRate/100*7700/7:p.goalRatePercent!=null
    ?p.weightKg*goalRate/100*7700/7
    :goal==='lose'
      ?legacyPercent!=null?-expenditure*legacyPercent/100:-Math.min(expenditure*.20,p.weightKg*.005*7700/7)
      :goal==='gain'
        ?legacyPercent!=null?expenditure*legacyPercent/100:Math.min(expenditure*.10,p.weightKg*.0015*7700/7)
        :0;

  // A selected pace resolves to the nearest kcal so each slider step moves the target; the legacy
  // percentage path keeps 25 kcal steps. Mirrors the server's Coach.Calculate.
  const anchoredMaintenance=goal==='maintain'&&p.targetWeightKg!=null;
  const targetStep=p.goalRatePercent!=null||anchoredMaintenance?1:25;
  const unconstrainedTarget=expenditure>0?Math.round((expenditure+rawChange)/targetStep)*targetStep:2000;
  const safetyFloor=expenditure>0?Math.ceil(Math.max(1500,expenditure*0.75)/25)*25:1500;
  // Explicit slider pace sets the target directly with a 1000 kcal baseline floor.
  // Profiles without an explicit pace rate retain the conservative 25% safety floor.
  const target=p.goalRatePercent!=null&&!anchoredMaintenance
    ?Math.max(unconstrainedTarget,1000)
    :Math.max(unconstrainedTarget,safetyFloor);
  const isFloored=expenditure>0&&target>unconstrainedTarget;
  const change=isFloored?target-Math.round(expenditure):Math.round(rawChange);

  const chosen=storedSplit(p);
  let protein:number;let fat:number;let carbs:number;let carbsBlocked=false;
  if(chosen){
    protein=Math.round(target*chosen.protein/100/4);
    const rawFat=target*chosen.fat/100/9;
    const rawCarbs=target*chosen.carbs/100/4;
    fat=Math.round(rawFat*10)/10;
    carbs=Math.round(rawCarbs*10)/10;
  }else{
    protein=p.proteinGrams??(p.weightKg>0?Math.round(p.weightKg*(p.resistanceTraining?2:1.6)):120);
    const rawFat=target*0.3/9;
    const remainingCarbEnergy=target-protein*4-rawFat*9;
    const rawCarbs=Math.abs(remainingCarbEnergy)<1e-9?0:remainingCarbEnergy/4;
    carbsBlocked=rawCarbs<0;
    fat=Math.round(rawFat*10)/10;
    carbs=carbsBlocked?0:Math.round(rawCarbs*10)/10;
  }

  return {
    resting:Math.round(resting),
    expenditure:Math.round(expenditure),
    change,
    target,
    safetyFloor,
    isFloored,
    carbsBlocked,
    rawChange:Math.round(rawChange),
    protein,
    fat,
    carbs,
    split:chosen??splitFromGrams(target,{protein,carbs,fat}),
    goalRatePercent:goalRate,
    weeklyCalories:target*7,
    dailyCalories:allocateWeeklyCalories(target*7,p.distributionShares),
  };
}

/** Preview Coach default independently of the currently selected preset or legacy gram override. */
export function calculateDefaultPace(p:ProfileDraft,acceptedExpenditure?:number|null,current?:string,maintenanceTrend?:number|null):LivePaceResult{
  return calculateLivePace({...p,proteinPercent:null,carbsPercent:null,fatPercent:null,
    macroPreset:null,proteinGrams:null},undefined,acceptedExpenditure,current,maintenanceTrend);
}

export const splitsEqual=(left:MacroSplit|null,right:MacroSplit|null)=>
  left!=null&&right!=null&&macroKeys.every(key=>left[key]===right[key]);
