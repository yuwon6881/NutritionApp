import type {Mutation,ProgressSummary,Weight} from '../types';
import {projectProgressWeightSummary} from './progress';

export type CachedTrend={trendKg:number|null;trendDate:string|null};

function isCompleteSummary(summary:ProgressSummary){
  return !summary.weight.historyUnavailable
    &&summary.weight.statistics.count!=null
    &&summary.weight.statistics.count===summary.weight.series.length;
}

/**
 * The latest cached trend on or before `date` across every cached chart period.
 * Periods overlap and long ones are sampled, so a point invalidated or removed by a newer
 * summary revision—or superseded by offline or acknowledged weigh-in changes—never leaks back
 * from an older cached summary.
 */
export function cachedTrendOnOrBefore(
  progress:Record<string,ProgressSummary>|undefined,
  date:string,
  queue:readonly Mutation[]=[],
  confirmedWeights?:readonly Weight[]
):CachedTrend{
  const summaries=Object.values(progress??{}).map(summary=>{
    const projected=queue.length||confirmedWeights?.length
      ?projectProgressWeightSummary({start:summary.start,end:summary.end},summary.weight,queue,confirmedWeights,summary.revision)
      :summary.weight;
    const series=projected?.series??summary.weight.series;
    const dates=new Map<string,number|null>();
    for(const point of series)dates.set(point.date,point.trendKg);
    return {summary,complete:isCompleteSummary(summary),series,dates};
  });

  const invalidatedByNewer=(pointDate:string,revision:number)=>summaries.some(other=>{
    if(other.summary.revision<=revision)return false;
    if(other.dates.has(pointDate))return other.dates.get(pointDate)==null;
    return other.complete&&other.summary.start<=pointDate&&pointDate<=other.summary.end;
  });

  let best:{date:string;kg:number;revision:number}|undefined;
  for(const {summary,series} of summaries){
    for(const point of series){
      if(point.date>date||point.trendKg==null)continue;
      if(invalidatedByNewer(point.date,summary.revision))continue;
      if(!best||point.date>best.date||(point.date===best.date&&summary.revision>best.revision))
        best={date:point.date,kg:point.trendKg,revision:summary.revision};
    }
  }
  return {trendKg:best?.kg??null,trendDate:best?.date??null};
}
