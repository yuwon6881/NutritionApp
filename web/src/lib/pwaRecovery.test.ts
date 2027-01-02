import {describe,it,expect} from 'vitest';
import {deferredRouteToApply,hasUncommittedPwaWork,updateStep} from './pwaUpdate';
import {parseNutritionReminderPayload} from './push/pushPayload';

describe('safe PWA update recovery',()=>{
  it('changes to the waiting version first, and only reloads where it has already taken over',()=>{
    expect(updateStep(true,false)).toBe('activate');
    expect(updateStep(false,false)).toBe('reload');
  });

  it('never reloads over an open dialog or a form in the page with unsaved edits',()=>{
    for(const versionWaits of [true,false]){
      expect(updateStep(versionWaits,hasUncommittedPwaWork(true,false))).toBe('hold');
      expect(updateStep(versionWaits,hasUncommittedPwaWork(false,true))).toBe('hold');
    }
    expect(hasUncommittedPwaWork(false,false)).toBe(false);
  });

  it('applies a launch route that waited for sign-in only while no work is open',()=>{
    expect(deferredRouteToApply('/',true,false)).toBe('/');
    expect(deferredRouteToApply('/coach',true,true)).toBeNull();
    // A live tap on a notification is an explicit request and still navigates.
    expect(deferredRouteToApply('/coach',false,true)).toBe('/coach');
    expect(deferredRouteToApply(null,true,false)).toBeNull();
  });

  it('recovers only known generic pushes, each routed to its own page',()=>{
    expect(parseNutritionReminderPayload({data:{kind:'food-estimate',route:'/food-log'}})).toEqual({kind:'food-estimate',route:'/food-log'});
    expect(parseNutritionReminderPayload({data:{kind:'food-estimate',route:'/coach'}})).toBeNull();
    expect(parseNutritionReminderPayload({data:{kind:'check-in',route:'/coach'}}))
      .toEqual({kind:'check-in',route:'/coach'});
    expect(parseNutritionReminderPayload({data:{kind:'check-in',route:'/diary?date=2026-09-21'}}))
      .toBeNull();
    expect(parseNutritionReminderPayload({kind:'check-in',route:'https://other.example/private'}))
      .toBeNull();
    expect(parseNutritionReminderPayload({data:{kind:'transaction',route:'/'}})).toBeNull();
    expect(parseNutritionReminderPayload({data:{kind:'check-in'}})).toBeNull();
  });
});
