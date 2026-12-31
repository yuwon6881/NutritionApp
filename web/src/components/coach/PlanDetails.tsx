import type {ProfileDraft} from '../../types';
import {planAnswers} from '../../lib/planAnswers';
import {PlanRows,type PlanRow} from './PlanRows';
import {getWeeklyScheduleSubtitle} from './WeeklyScheduleReview';

export type PlanQuickStep='body'|'goal'|'pace'|'macros'|'distribution';

/** The saved inputs behind the targets. Each line opens the plan at the step that changes it. */
export function PlanDetails({onEditStep,disabled,...plan}:Omit<Parameters<typeof planAnswers>[0],'profile'>&{
  profile:ProfileDraft;
  onEditStep:(step:PlanQuickStep)=>void;
  disabled?:boolean;
}){
  const goal=plan.profile.goal||'maintain';
  const answers=planAnswers({...plan,profile:{...plan.profile,goal}});
  const week=plan.dailyCalories;
  const rows:PlanRow<PlanQuickStep>[]=[
    {step:'goal',label:'Goal',value:[answers.goal,answers.target].filter(Boolean).join(goal==='maintain'?' at ':' to ')},
    ...(answers.pace?[{step:'pace' as const,label:'Pace',value:answers.pace}]:[]),
    {step:'macros',label:'Macros',value:answers.macros},
    ...(week?.length===7?[{step:'distribution' as const,label:'Weekly split',value:answers.distribution||getWeeklyScheduleSubtitle([...week])}]:[]),
    {step:'body',label:'Body',value:answers.body},
  ];
  return <PlanRows rows={rows} disabled={disabled} name={row=>`Edit ${row.label.toLowerCase()}`} onPick={onEditStep}/>;
}
