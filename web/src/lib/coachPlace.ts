import type {Profile,ProfileDraft} from '../types';
import {storedSplit} from './coachCalc';

export type StepKey='body'|'activity'|'goal'|'goal-details'|'pace'|'macros'|'macro-adjustments'|'distribution'|'review';

/** Where Coach opens: a finished cut or bulk goes straight to the question about the next goal. */
export function coachOpensAt(choosingNextGoal:boolean):{tab:'targets'|'plan';step:StepKey}{
  return choosingNextGoal?{tab:'plan',step:'goal-details'}:{tab:'targets',step:'body'};
}

/** Pace and Adjust exist only for some plans; a plan without them falls back to the step before. */
export function stepIn(profile:ProfileDraft,step:StepKey):StepKey{
  if(step==='pace'&&profile.goal==='maintain')return 'goal-details';
  const preset=profile.macroPreset??(storedSplit(profile)?'custom':'auto');
  return step==='macro-adjustments'&&preset!=='custom'?'macros':step;
}

export const isMaintenanceConfirmed=(profile:Profile|null)=>profile?.goal==='maintain'&&profile.targetWeightKg!=null;
