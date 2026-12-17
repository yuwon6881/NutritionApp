import {describe,it,expect} from 'vitest';
import {deferredRouteToApply,getPwaUpdateNoticeState,hasUncommittedPwaWork} from './pwaUpdate';
import {summarizePwaPendingWork} from './pwaReadiness';
import {parseNutritionReminderPayload} from './push/pushPayload';

describe('safe PWA update recovery',()=>{
  it('shows an explicit reload action after activation instead of reloading sibling tabs',()=>{
    expect(getPwaUpdateNoticeState(true,false)).toEqual({kind:'activated',canReload:true});
    expect(getPwaUpdateNoticeState(true,true)).toEqual({kind:'activated',canReload:false});
    expect(getPwaUpdateNoticeState(false,false)).toEqual({kind:'none'});
  });

  it('blocks the reload action for dirty inline reminder settings as well as open dialogs',()=>{
    expect(hasUncommittedPwaWork(false,true)).toBe(true);
    expect(getPwaUpdateNoticeState(true,hasUncommittedPwaWork(false,true)))
      .toEqual({kind:'activated',canReload:false});
    expect(hasUncommittedPwaWork(false,false)).toBe(false);
  });

  it('applies a launch route that waited for sign-in only while no work is open',()=>{
    expect(deferredRouteToApply('/',true,false)).toBe('/');
    expect(deferredRouteToApply('/coach',true,true)).toBeNull();
    // A live tap on a notification is an explicit request and still navigates.
    expect(deferredRouteToApply('/coach',false,true)).toBe('/coach');
    expect(deferredRouteToApply(null,true,false)).toBeNull();
  });

  it('includes durable scan uploads in saved-work status and never shows all-clear while checking fails',()=>{
    expect(summarizePwaPendingWork(1,0,0,0,2)).toMatchObject({total:3,complete:true,scanDraftCount:2});
    expect(summarizePwaPendingWork(0,0,0,0,null)).toMatchObject({total:0,complete:false});
    expect(summarizePwaPendingWork(0,0,0,0,-1)).toMatchObject({total:0,complete:false,scanCountFailed:true});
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
