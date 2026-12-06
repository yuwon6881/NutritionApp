import type {ProgressSummary} from '../types';

export type CachedTrend={trendKg:number|null;trendDate:string|null};

/**
 * The latest cached trend on or before `date` across every cached chart period.
 * Periods overlap and long ones are sampled, so a point without a trend is skipped rather than
 * hiding an earlier trend, and the same date from a newer summary revision wins over a stale one.
 */
export function cachedTrendOnOrBefore(progress:Record<string,ProgressSummary>|undefined,date:string):CachedTrend{
  let best:{date:string;kg:number;revision:number}|undefined;
  for(const summary of Object.values(progress??{})){
    for(const point of summary.weight.series){
      if(point.date>date||point.trendKg==null)continue;
      if(!best||point.date>best.date||(point.date===best.date&&summary.revision>best.revision))
        best={date:point.date,kg:point.trendKg,revision:summary.revision};
    }
  }
  return {trendKg:best?.kg??null,trendDate:best?.date??null};
}
