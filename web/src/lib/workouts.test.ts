import {describe,expect,it} from 'vitest';
import type {TrainingSummary} from '../types';
import {aimAt,takeTarget} from './pageTarget';
import {syncedLabel,workoutPlan} from './workouts';

const session=(id:string,status:TrainingSummary['status'],extra:Partial<TrainingSummary>={}):TrainingSummary=>({
  id,status,localDate:'2026-10-07',startedAt:null,finishedAt:null,workoutName:id,muscleGroups:[],workingSetCount:0,
  externalVolumeKg:null,systemVolumeKg:null,averageRpe:null,...extra,
});

describe('workoutPlan',()=>{
  it('lists a program week in its order with how much is done and what is next',()=>{
    const plan=workoutPlan([
      session('Legs','upcoming',{programPosition:3}),
      session('Push','completed',{programPosition:1}),
      session('Pull','upcoming',{programPosition:2}),
      session('Push again','upcoming',{programPosition:1}),
    ],'2026-10-07');
    expect(plan.items.map(item=>item.id)).toEqual(['Push','Pull','Legs']);
    expect(plan.progress).toEqual({done:1,total:3});
    expect(plan.next?.id).toBe('Pull');
  });
  it('puts a session under way before the ones still planned',()=>{
    expect(workoutPlan([session('Pull','upcoming',{programPosition:1}),session('Legs','in_progress',{programPosition:2})],'2026-10-07').next?.id).toBe('Legs');
  });
  it('has nothing next once the week is done, and no progress without a program',()=>{
    expect(workoutPlan([session('Push','completed',{programPosition:1})],'2026-10-07')).toMatchObject({progress:{done:1,total:1},next:null});
    const loose=workoutPlan([session('Old','completed',{localDate:'2026-09-20'}),session('Run','completed',{localDate:'2026-10-05'}),session('Swim','upcoming')],'2026-10-07');
    expect(loose).toMatchObject({progress:null,next:{id:'Swim'}});
    expect(loose.items.map(item=>item.id)).toEqual(['Run','Swim']);
    expect(workoutPlan([],'2026-10-07')).toEqual({items:[],progress:null,next:null});
  });
  it('keeps to today and the six days before it without a program',()=>{
    const plan=workoutPlan([session('Week ago','completed',{localDate:'2026-09-30'}),session('Six days ago','completed',{localDate:'2026-10-01'})],'2026-10-07');
    expect(plan.items.map(item=>item.id)).toEqual(['Six days ago']);
  });
});

it('says when an app last answered in the person\'s own day, or nothing when that is unknown',()=>{
  expect(syncedLabel('2026-10-06T17:03:00Z','Asia/Kuala_Lumpur','2026-10-07')).toMatch(/^today at /);
  expect(syncedLabel('2026-10-06T15:59:00Z','Asia/Kuala_Lumpur','2026-10-07')).toMatch(/^yesterday at /);
  expect(syncedLabel('invalid','UTC','2026-10-07')).toBeNull();
  expect(syncedLabel(null,'UTC','2026-10-07')).toBeNull();
});

it('hands a page the card a link asked for once',()=>{
  aimAt('workouts');
  expect(takeTarget()).toBe('workouts');
  expect(takeTarget()).toBeNull();
});
