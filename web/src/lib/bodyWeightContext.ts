import type {BodyDraft,BodyWeightContext,LocalData} from '../types';
import {api} from './api';
import {cachedTrendOnOrBefore} from './cachedTrend';

/** The weight that stands beside a new Body record, from what this device holds, so saving the record waits for no answer. */
export function cachedWeightContext(local:LocalData|undefined,date:string):BodyWeightContext{
  const scale=(local?.state.weights??[]).filter(weight=>!weight.deleted&&weight.date<=date).sort((a,b)=>a.date.localeCompare(b.date)).at(-1);
  const trend=cachedTrendOnOrBefore(local?.progress,date,local?.queue,local?.state.weights);
  return {scaleKg:scale?.kg??null,scaleDate:scale?.date??null,trendKg:trend.trendKg,trendDate:trend.trendDate,capturedAt:new Date().toISOString(),calculationVersion:'coach-trend-half-life-7d-v1',provenance:'cached'};
}

/**
 * The same weight as the server has it, asked right before a new record is first sent: the server knows the whole history
 * and this device may not. This device's own answer stays when it holds a later weigh-in, or when the server gives none.
 */
export async function confirmWeightContext(draft:BodyDraft,headers?:Record<string,string>):Promise<BodyWeightContext|undefined>{
  const cached=draft.weightContext;
  if(cached?.provenance!=='cached')return cached;
  try{
    const confirmed=await api<BodyWeightContext>('/body-records/weight-context?date='+encodeURIComponent(draft.date),undefined,'GET',headers&&{headers});
    return (cached.scaleDate??'')>(confirmed.scaleDate??'')?cached:confirmed;
  }catch{return cached;}
}
