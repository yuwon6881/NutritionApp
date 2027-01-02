import type {Profile,ProfileDraft} from '../types';
import {storedSplit} from './coachCalc';
import type {SavedProfile} from './profileDraft';

export type StepKey='body'|'activity'|'goal'|'goal-details'|'pace'|'macros'|'macro-adjustments'|'distribution'|'review';

/** Where Coach opens. A finished goal asks which one comes next, whatever it was: none of them is assumed. */
export function coachOpensAt({choosingNextGoal}:Pick<SavedProfile,'choosingNextGoal'>):{tab:'targets'|'plan';step:StepKey}{
  return choosingNextGoal?{tab:'plan',step:'goal'}:{tab:'targets',step:'body'};
}

// Both start at recommended values, so a first plan is not asked about them: Review shows each as a line to change.
const LEFT_TO_REVIEW:readonly StepKey[]=['macros','macro-adjustments','distribution'];

/** True for what a first plan opens beside its steps rather than as one of them. */
export const isBesideSetup=(step:StepKey)=>LEFT_TO_REVIEW.includes(step);

/**
 * The steps of a plan in order. A held weight has no pace, and only a custom macro split is adjusted. A first plan
 * leaves macros and distribution to its review.
 */
export function planSteps(goal:ProfileDraft['goal'],customMacros:boolean,firstPlan=false):{id:StepKey;label:string}[]{
  const steps:{id:StepKey;label:string}[]=[
    {id:'body',label:'Body'},
    {id:'activity',label:'Activity'},
    {id:'goal',label:'Goal'},
    {id:'goal-details',label:'Goal details'},
    ...(goal==='maintain'?[]:[{id:'pace' as const,label:'Pace'}]),
    {id:'macros',label:'Macros'},
    ...(customMacros?[{id:'macro-adjustments' as const,label:'Adjust'}]:[]),
    {id:'distribution',label:'Distribution'},
    {id:'review',label:'Review'}
  ];
  return firstPlan?steps.filter(step=>!isBesideSetup(step.id)):steps;
}

/**
 * Pace and Adjust exist only for some plans; a plan without them falls back to the step before. Everything after the
 * goal depends on it, so a plan without one goes back to choosing it.
 */
export function stepIn(profile:ProfileDraft,step:StepKey):StepKey{
  if(!profile.goal&&step!=='body'&&step!=='activity')return 'goal';
  if(step==='pace'&&profile.goal==='maintain')return 'goal-details';
  const preset=profile.macroPreset??(storedSplit(profile)?'custom':'auto');
  return step==='macro-adjustments'&&preset!=='custom'?'macros':step;
}

export const isMaintenanceConfirmed=(profile:Profile|null)=>profile?.goal==='maintain'&&profile.targetWeightKg!=null;
