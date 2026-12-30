import {describe,expect,it} from 'vitest';
import type {GoalProgress,PhaseDecision} from '../types';
import {goalMetric,goalOutcome,goalStanding} from './goalDecision';

const goal=(extra:Partial<GoalProgress>):GoalProgress=>({mode:'weight',goal:'lose',percent:null,complete:false,estimatedFinish:null,phaseEnd:null,trendWeight:null,weeklyChange:null,explanation:'',...extra});
const decided=(decision:string):PhaseDecision=>({id:'phase',revision:1,deleted:false,date:'2026-09-08',profileRevision:1,reachedBy:'scale',decision});

describe('where a goal stands',()=>{
  it('waits for a decision once the weight it is judged by is there',()=>{
    expect(goalStanding(goal({scaleReached:true}),'scale')).toBe('reached');
    expect(goalStanding(goal({trendReached:true}),'scale')).toBe('reached');
    expect(goalStanding(goal({trendReached:true,scaleReached:true,awaitingTrend:true}),'trend')).toBe('reached');
    expect(goalStanding(goal({mode:'duration',durationReached:true}),'trend')).toBe('reached');
  });
  it('stays open while the trend is still to come',()=>{
    expect(goalStanding(goal({scaleReached:true}),'trend')).toBe('open');
    expect(goalStanding(goal({scaleReached:true,awaitingTrend:true}),'scale')).toBe('open');
    expect(goalStanding(null,'scale')).toBe('open');
  });
  it('is complete once the person said so, and names both ends the same way',()=>{
    expect(goalStanding(goal({complete:true}),'trend')).toBe('complete');
    expect(goalOutcome(goal({complete:true}))).toBe('Goal reached');
    expect(goalOutcome(goal({scaleReached:true}))).toBe('Goal reached');
    expect(goalOutcome(goal({mode:'duration',goal:'maintain',durationReached:true}))).toBe('Maintenance finished');
    expect(goalOutcome(goal({}))).toBeNull();
  });
});

it('judges a goal by the trend once the person chose to wait for it, whatever the setting',()=>{
  expect(goalMetric('scale',undefined)).toBe('scale');
  expect(goalMetric('scale',decided('await-trend'))).toBe('trend');
  expect(goalMetric('scale',decided('completed'))).toBe('scale');
  expect(goalMetric(undefined,undefined)).toBe('scale');
});
