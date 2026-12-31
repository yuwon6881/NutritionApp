import {describe,expect,it} from 'vitest';
import type {AppState,CoachResult,GoalProgress,PhaseDecision,Profile,WeightGoalMetric} from '../types';
import {ringPrompt} from './checkIn';
import {currentGoal} from './currentGoal';
import {project} from './projection';

const today='2026-09-08';
const day=(ago:number)=>new Date(Date.parse(today)-ago*86400000).toISOString().slice(0,10);
const weighIns=(kgs:readonly number[])=>kgs.map((kg,index)=>({id:`w${index}`,revision:1,deleted:false,date:day(kgs.length-1-index),kg}));
const flat=(kg:number,count=28)=>Array.from({length:count},()=>kg);
const cut={age:30,heightCm:175,weightKg:80,sex:'male',activity:1.4,goal:'lose',phaseMode:'weight',phaseStartWeightKg:80,targetWeightKg:75,goalRatePercent:-.5} as unknown as Profile;
const decided=(decision:string):PhaseDecision=>({id:'phase',revision:5,deleted:false,date:today,profileRevision:3,reachedBy:'scale',decision});

function app({kgs=flat(80),profile=cut,metric='scale',decision,accepted,planRevision=3,planDaysAgo=1}:{
  kgs?:readonly number[];profile?:Profile;metric?:WeightGoalMetric;decision?:string;accepted?:Partial<GoalProgress>;planRevision?:number;planDaysAgo?:number;
}={}):AppState{
  const result:Partial<CoachResult>={calories:2000,goalProgress:accepted as GoalProgress|undefined,phaseComplete:accepted?.complete};
  return {profile,profileRevision:3,start:day(89),end:day(-1),weights:weighIns(kgs),weightTrendSeed:[],entries:[],foods:[],days:[],checkIns:[],
    settings:{checkInWeekday:2,revision:1,weightGoalMetric:metric},phaseDecisions:decision?[decided(decision)]:[],
    plans:[{id:'plan',revision:4,deleted:false,date:day(planDaysAgo),inputRevision:3,profileRevision:planRevision,resultJson:JSON.stringify(result)}]} as unknown as AppState;
}

/** A month at 78.5 kg, then one scale reading past the target: there by the scale, not by the trend. */
const oneLowReading=[...flat(78.5,27),74.8];

describe('a goal judged by the scale or by the trend',()=>{
  it('is reached by whichever weight it follows, and by the end of a timed phase whatever it follows',()=>{
    expect(currentGoal(app({kgs:oneLowReading}),today).standing).toBe('reached');
    expect(currentGoal(app({kgs:oneLowReading,metric:'trend'}),today).standing).toBe('open');
    for(const metric of ['scale','trend'] as const){
      expect(currentGoal(app({kgs:flat(74.5),metric}),today).standing).toBe('reached');
      const timed={...cut,goal:'gain',phaseMode:'duration',phaseStart:day(56),durationWeeks:8} as Profile;
      expect(currentGoal(app({profile:timed,metric}),today).standing).toBe('reached');
    }
  });

  it('goes by the weigh-ins of today, not by what the last accepted plan recorded',()=>{
    // A check-in accepted on a low day records the target as reached; the scale has gone back up since.
    const state=app({kgs:flat(77),accepted:{mode:'weight',goal:'lose',scaleReached:true,trendReached:true,percent:100,remaining:0}});
    expect(currentGoal(state,today)).toMatchObject({standing:'open',progress:{scaleReached:false,trendReached:false}});
  });

  it('does not hand the end of the last goal to one that was just saved',()=>{
    const bulk={...cut,goal:'gain',phaseMode:'duration',phaseStart:today,durationWeeks:8,targetWeightKg:null} as Profile;
    const finished={mode:'duration',goal:'maintain',durationReached:true,complete:true,percent:100};
    expect(currentGoal(app({profile:bulk,planRevision:2,accepted:finished}),today)).toMatchObject({standing:'open',progress:{percent:0,durationReached:false}});
  });

  it('never reads as finished while weigh-ins are still missing, and says how many',()=>{
    // The trend passed the target today; two more weigh-ins have to agree.
    const falling=[...flat(80,14),...Array.from({length:14},(_,index)=>80-.55*(index+1))];
    const states=falling.map((_,index)=>currentGoal(app({kgs:falling.slice(0,index+1),metric:'trend'}),today));
    for(const {standing,progress} of states)if(standing==='open')expect(progress!.percent!).toBeLessThan(100);
    // Two low readings on a new account, and three that are a week old.
    const two=currentGoal(app({kgs:[74.5,74.5]}),today);
    expect(two).toMatchObject({standing:'open',progress:{remaining:0,weighInsToConfirm:1}});
    expect(two.progress!.percent!).toBeLessThan(100);
    const stale=app({kgs:flat(74.5,3)});
    stale.weights=stale.weights.map(weight=>({...weight,date:new Date(Date.parse(weight.date)-7*86400000).toISOString().slice(0,10)}));
    expect(currentGoal(stale,today)).toMatchObject({standing:'open',progress:{weighInsToConfirm:1}});
    expect(currentGoal(app({kgs:flat(77)}),today).progress!.weighInsToConfirm).toBeNull();
  });

  it('stops waiting for the trend once the person goes back to the scale',()=>{
    const waiting=app({kgs:oneLowReading,metric:'trend',decision:'await-trend'});
    expect(currentGoal(waiting,today)).toMatchObject({standing:'open',metric:'trend'});
    const change=(data:object)=>project(waiting,[{id:'op',kind:'settings',recordId:'me',expectedRevision:1,data,delete:false}]);
    expect(currentGoal(change({weightGoalMetric:'scale'}),today)).toMatchObject({standing:'reached',metric:'scale'});
    expect(currentGoal(change({weightUnit:'lb'}),today)).toMatchObject({standing:'open',metric:'trend'});
  });
});

describe('what the calorie ring asks for',()=>{
  const due={planDaysAgo:14};
  it('shows a finished goal by either weight, before a check-in that is due as well',()=>{
    expect(ringPrompt(app({kgs:oneLowReading}),today)).toBe('goal');
    expect(ringPrompt(app({kgs:oneLowReading,...due}),today)).toBe('goal');
    expect(ringPrompt(app({kgs:flat(74.5),metric:'trend',...due}),today)).toBe('goal');
  });
  it('shows a due check-in while the goal runs, also while it waits for the trend',()=>{
    expect(ringPrompt(app(),today)).toBeNull();
    expect(ringPrompt(app(due),today)).toBe('check-in');
    expect(ringPrompt(app({kgs:oneLowReading,metric:'trend',...due}),today)).toBe('check-in');
    expect(ringPrompt(app({kgs:oneLowReading,decision:'await-trend',...due}),today)).toBe('check-in');
  });
  it('keeps asking until a finished cut has its successor, while a finished maintenance phase carries on',()=>{
    expect(ringPrompt(app({kgs:flat(74.5),decision:'completed',...due}),today)).toBe('goal');
    const hold={...cut,goal:'maintain',phaseMode:'duration',phaseStart:day(28),durationWeeks:4,targetWeightKg:80} as Profile;
    expect(ringPrompt(app({profile:hold}),today)).toBe('goal');
    expect(ringPrompt(app({profile:hold,decision:'completed'}),today)).toBeNull();
    expect(ringPrompt(app({profile:hold,decision:'completed',...due}),today)).toBe('check-in');
  });
});
