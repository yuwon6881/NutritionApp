import {describe,expect,it} from 'vitest';
import type {Mutation,ProgressSummary,ProgressWeightPoint,Weight} from '../types';
import {cachedTrendOnOrBefore} from './cachedTrend';

function summary(revision:number,series:ProgressWeightPoint[],options?:{start?:string;end?:string;count?:number;historyUnavailable?:boolean}):ProgressSummary{
  return {period:'month',start:options?.start??'2026-01-01',end:options?.end??'2026-12-31',revision,grouping:{weight:'daily',energy:'daily'},
    weight:{statistics:{count:options?.count??series.length,averageKg:null,minimumKg:null,maximumKg:null,firstKg:null,latestKg:null,latestTrendKg:null,trendChangeKg:null},series,editableWeighIns:[],historyUnavailable:options?.historyUnavailable},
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

  it('ignores an older sampled trend once a newer complete summary deletes or excludes that date',()=>{
    const progress={
      all:summary(4,[
        {date:'2026-02-20',scaleKg:81,trendKg:81.1},
        {date:'2026-03-10',scaleKg:80,trendKg:80.5},
      ],{count:10}),
      // Complete (unsampled) month cache at revision 9 no longer has 2026-03-10.
      month:summary(9,[{date:'2026-03-05',scaleKg:80.2,trendKg:80.3}],{start:'2026-03-01',end:'2026-03-31',count:1}),
    };
    expect(cachedTrendOnOrBefore(progress,'2026-03-12')).toEqual({trendKg:80.3,trendDate:'2026-03-05'});

    const excluded={
      all:summary(4,[
        {date:'2026-02-20',scaleKg:81,trendKg:81.1},
        {date:'2026-03-10',scaleKg:80,trendKg:80.5},
      ],{count:10}),
      year:summary(9,[{date:'2026-03-10',scaleKg:80,trendKg:null}],{count:50}),
    };
    expect(cachedTrendOnOrBefore(excluded,'2026-03-12')).toEqual({trendKg:81.1,trendDate:'2026-02-20'});
  });

  it('invalidates cached trends affected by pending offline weight mutations or newer confirmed weights',()=>{
    const progress={
      month:summary(10,[
        {date:'2026-03-08',scaleKg:80,trendKg:80.1},
        {date:'2026-03-10',scaleKg:80,trendKg:80},
      ],{start:'2026-02-15',end:'2026-03-15'}),
    };
    const queue:Mutation[]=[{id:'m1',kind:'weight',recordId:'w1',expectedRevision:10,data:{date:'2026-03-10',kg:82},delete:false}];
    expect(cachedTrendOnOrBefore(progress,'2026-03-12',queue)).toEqual({trendKg:80.1,trendDate:'2026-03-08'});

    const acknowledged:Weight[]=[{id:'w1',revision:11,deleted:true,date:'2026-03-08',kg:80}];
    expect(cachedTrendOnOrBefore(progress,'2026-03-12',[],acknowledged)).toEqual({trendKg:null,trendDate:null});
  });
});
