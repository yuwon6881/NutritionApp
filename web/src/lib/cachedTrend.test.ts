import {describe,expect,it} from 'vitest';
import type {ProgressSummary,ProgressWeightPoint} from '../types';
import {cachedTrendOnOrBefore} from './cachedTrend';

function summary(revision:number,series:ProgressWeightPoint[]):ProgressSummary{
  return {period:'month',start:'2026-01-01',end:'2026-12-31',revision,grouping:{weight:'daily',energy:'daily'},
    weight:{statistics:{count:series.length,averageKg:null,minimumKg:null,maximumKg:null,firstKg:null,latestKg:null,latestTrendKg:null,trendChangeKg:null},series,editableWeighIns:[]},
    energy:{statistics:{days:0,loggedDays:0,completeDays:0,totalIntake:null,averageIntake:null,averageMaintenance:null,totalBalance:null,surplusDays:0,deficitDays:0},series:[]}};
}

describe('cached trend for offline body records',()=>{
  it('prefers the newest summary revision for a shared date',()=>{
    const progress={
      'range:2026-01-01:2026-03-31':summary(9,[{date:'2026-03-10',scaleKg:80,trendKg:80.4}]),
      all:summary(4,[{date:'2026-03-10',scaleKg:80,trendKg:81.2}]),
    };
    expect(cachedTrendOnOrBefore(progress,'2026-03-12')).toEqual({trendKg:80.4,trendDate:'2026-03-10'});
  });

  it('takes the nearest date across a sampled and a detailed period and skips filtered readings',()=>{
    const progress={
      all:summary(5,[{date:'2026-01-01',scaleKg:82,trendKg:82},{date:'2026-06-01',scaleKg:78,trendKg:78.5}]),
      month:summary(5,[{date:'2026-03-09',scaleKg:80,trendKg:80.1},{date:'2026-03-11',scaleKg:85,trendKg:null}]),
    };
    expect(cachedTrendOnOrBefore(progress,'2026-03-12')).toEqual({trendKg:80.1,trendDate:'2026-03-09'});
    expect(cachedTrendOnOrBefore(progress,'2025-12-31')).toEqual({trendKg:null,trendDate:null});
    expect(cachedTrendOnOrBefore(undefined,'2026-03-12')).toEqual({trendKg:null,trendDate:null});
  });
});
