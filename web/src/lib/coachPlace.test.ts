import {expect,it} from 'vitest';
import type {ProfileDraft} from '../types';
import {coachOpensAt,isMaintenanceConfirmed,stepIn} from './coachPlace';

const plan=(change:Partial<ProfileDraft>)=>({goal:'lose',macroPreset:null,proteinPercent:null,carbsPercent:null,fatPercent:null,...change}) as ProfileDraft;

it('opens on the targets, or on the next goal once a phase is complete',()=>{
  const cut=plan({}) as never,hold=plan({goal:'maintain'}) as never;
  expect(coachOpensAt({choosingNextGoal:false,profile:cut})).toEqual({tab:'targets',step:'body'});
  expect(coachOpensAt({choosingNextGoal:true,profile:cut})).toEqual({tab:'plan',step:'goal-details'});
  // After maintenance any goal may follow, so the question is which one.
  expect(coachOpensAt({choosingNextGoal:true,profile:hold})).toEqual({tab:'plan',step:'goal'});
});

it('falls back from a step the plan does not have',()=>{
  expect(stepIn(plan({goal:'maintain'}),'pace')).toBe('goal-details');
  expect(stepIn(plan({}),'pace')).toBe('pace');
  expect(stepIn(plan({}),'macro-adjustments')).toBe('macros');
  expect(stepIn(plan({macroPreset:'custom'}),'macro-adjustments')).toBe('macro-adjustments');
  expect(stepIn(plan({goal:'maintain'}),'review')).toBe('review');
});

it('treats a maintenance weight as confirmed only when one is saved',()=>{
  expect(isMaintenanceConfirmed(null)).toBe(false);
  expect(isMaintenanceConfirmed(plan({goal:'maintain',targetWeightKg:null}) as never)).toBe(false);
  expect(isMaintenanceConfirmed(plan({goal:'maintain',targetWeightKg:80}) as never)).toBe(true);
  expect(isMaintenanceConfirmed(plan({targetWeightKg:75}) as never)).toBe(false);
});
