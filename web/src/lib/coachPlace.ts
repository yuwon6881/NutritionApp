import type {Profile,ProfileDraft} from '../types';
import {storedSplit} from './coachCalc';
import type {SavedProfile} from './profileDraft';

export type StepKey='body'|'activity'|'goal'|'goal-details'|'pace'|'macros'|'macro-adjustments'|'distribution'|'review';

/** Where Coach opens. A finished goal asks which one comes next, whatever it was: none of them is assumed. */
export function coachOpensAt({choosingNextGoal}:Pick<SavedProfile,'choosingNextGoal'>):{tab:'targets'|'plan';step:StepKey}{
  return choosingNextGoal?{tab:'plan',step:'goal'}:{tab:'targets',step:'body'};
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
