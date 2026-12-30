import {ChevronRight} from 'lucide-react';
import type {ProfileDraft,UnitPreferences} from '../../types';
import {displayHeight,displayWeight,weightLabel} from '../../lib/units';
import {goalLabel} from '../../lib/goalHistory';
import {paceSentence} from '../../lib/coachTargetSummary';
import {allDaysEqual} from '../../lib/coachPlanHelpers';
import {Button} from '../ui/Button';
import {FactLine} from '../ui/FactLine';
import {getWeeklyScheduleSubtitle} from './WeeklyScheduleReview';

export type PlanQuickStep='body'|'goal'|'pace'|'macros'|'distribution';

interface PlanRow {step:PlanQuickStep;label:string;value:string}

/** The saved inputs behind the targets. Each line opens the plan at the step that changes it. */
export function PlanDetails({profile,weightKg,macroLabel,age,units,dailyCalories,onEditStep,disabled}:{
  profile:ProfileDraft;
  weightKg:number|null|undefined;
  macroLabel:string;
  age:number|string|null|undefined;
  units:UnitPreferences;
  /** The accepted plan's calories for each day of the week, when there is one. */
  dailyCalories?:readonly number[]|null;
  onEditStep:(step:PlanQuickStep)=>void;
  disabled?:boolean;
}){
  const paced=profile.goal&&profile.goal!=='maintain';
  const rate=profile.goalRatePercent??(profile.goal==='lose'?-0.5:0.15);
  const target=profile.targetWeightKg==null?'':` ${paced?'to':'at'} ${displayWeight(profile.targetWeightKg,units.weight,1)} ${weightLabel(units.weight)}`;
  const body=[
    `${displayWeight(profile.weightKg,units.weight,1)} ${weightLabel(units.weight)}`,
    displayHeight(profile.heightCm,units.height),
    age?`${age} yrs`:null
  ].filter((value):value is string=>Boolean(value)).join(' · ');
  const rows:PlanRow[]=[
    {step:'goal',label:'Goal',value:`${goalLabel(profile.goal||'maintain')}${target}`},
    ...(paced?[{step:'pace' as const,label:'Pace',value:paceSentence(rate,weightKg,units.weight).split(' · ')[0]}]:[]),
    {step:'macros',label:'Macros',value:macroLabel},
    ...(dailyCalories?.length===7?[{step:'distribution' as const,label:'Weekly split',value:allDaysEqual([...dailyCalories])?'Same every day':getWeeklyScheduleSubtitle([...dailyCalories])}]:[]),
    {step:'body',label:'Body',value:body},
  ];
  return <dl className="plan-rows">
    {rows.map(({step,label,value})=><div key={step} className="plan-row">
      <dt>{label}</dt>
      <dd>
        <span className="plan-row-value"><FactLine text={value}/></span>
        <Button presentation="plain" className="plan-row-edit" disabled={disabled} aria-label={`Edit ${label.toLowerCase()}`} onClick={()=>onEditStep(step)}/>
        <ChevronRight size={18} className="plan-row-chevron" aria-hidden="true"/>
      </dd>
    </div>)}
  </dl>;
}
