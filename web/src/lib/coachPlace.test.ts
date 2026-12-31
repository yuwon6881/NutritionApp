import {expect,it} from 'vitest';
import type {ProfileDraft} from '../types';
import {coachOpensAt,isMaintenanceConfirmed,stepIn} from './coachPlace';

const plan=(change:Partial<ProfileDraft>)=>({goal:'lose',macroPreset:null,proteinPercent:null,carbsPercent:null,fatPercent:null,...change}) as ProfileDraft;

it('opens on the targets, or on the next goal once a phase is complete',()=>{
  expect(coachOpensAt({choosingNextGoal:false})).toEqual({tab:'targets',step:'body'});
  expect(coachOpensAt({choosingNextGoal:true})).toEqual({tab:'plan',step:'goal'});
});

it('falls back from a step the plan does not have',()=>{
  expect(stepIn(plan({goal:'maintain'}),'pace')).toBe('goal-details');
  expect(stepIn(plan({}),'pace')).toBe('pace');
  expect(stepIn(plan({}),'macro-adjustments')).toBe('macros');
  expect(stepIn(plan({macroPreset:'custom'}),'macro-adjustments')).toBe('macro-adjustments');
  expect(stepIn(plan({goal:'maintain'}),'review')).toBe('review');
  // Everything after the goal depends on it, so a plan still waiting for one goes back to choosing it.
  expect(stepIn(plan({goal:''}),'macros')).toBe('goal');
  expect(stepIn(plan({goal:''}),'goal-details')).toBe('goal');
  expect(stepIn(plan({goal:''}),'body')).toBe('body');
});

it('treats a maintenance weight as confirmed only when one is saved',()=>{
  expect(isMaintenanceConfirmed(null)).toBe(false);
  expect(isMaintenanceConfirmed(plan({goal:'maintain',targetWeightKg:null}) as never)).toBe(false);
  expect(isMaintenanceConfirmed(plan({goal:'maintain',targetWeightKg:80}) as never)).toBe(true);
  expect(isMaintenanceConfirmed(plan({targetWeightKg:75}) as never)).toBe(false);
});
