import {expect,it} from 'vitest';
import type {ProfileDraft} from '../types';
import {coachOpensAt,isBesideSetup,isMaintenanceConfirmed,planSteps,stepIn} from './coachPlace';

const plan=(change:Partial<ProfileDraft>)=>({goal:'lose',macroPreset:null,proteinPercent:null,carbsPercent:null,fatPercent:null,...change}) as ProfileDraft;

it('opens on the targets, or on the next goal once a phase is complete',()=>{
  expect(coachOpensAt({choosingNextGoal:false})).toEqual({tab:'targets',step:'body'});
  expect(coachOpensAt({choosingNextGoal:true})).toEqual({tab:'plan',step:'goal'});
});

it('lists only the steps a plan has',()=>{
  const ids=(...plan:Parameters<typeof planSteps>)=>planSteps(...plan).map(step=>step.id).join(' ');
  expect(ids('lose',false)).toBe('body activity goal goal-details pace macros distribution review');
  expect(ids('maintain',false)).toBe('body activity goal goal-details macros distribution review');
  expect(ids('',true)).toBe('body activity goal goal-details pace macros macro-adjustments distribution review');
});

it('leaves the two steps with recommended values out of a first plan',()=>{
  const ids=(...plan:Parameters<typeof planSteps>)=>planSteps(...plan).map(step=>step.id).join(' ');
  expect(ids('lose',false,true)).toBe('body activity goal goal-details pace review');
  expect(ids('gain',true,true)).toBe('body activity goal goal-details pace review');
  expect(ids('maintain',false,true)).toBe('body activity goal goal-details review');
  expect(planSteps('lose',true).filter(step=>isBesideSetup(step.id)).map(step=>step.label)).toEqual(['Macros','Adjust','Distribution']);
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
