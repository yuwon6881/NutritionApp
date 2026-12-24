import type {Entry,Food,Mutation,UnitPreferences,Weight} from '../types';
import {api,ApiError} from './api';
import {reviewEntry,reviewFood,reviewWeighIn,type ConflictReview} from './conflictReview';
import {shiftDate} from './energyBalance';

async function savedEntry(id:string):Promise<Entry|null>{
  try{return await api<Entry>(`/diary/entries/${encodeURIComponent(id)}`);}
  catch(ex){
    if(ex instanceof ApiError&&ex.status===404)return null;
    throw ex;
  }
}

async function weighInOn(date:string):Promise<Weight[]>{
  return (await api<{items:Weight[]}>(`/progress/weigh-ins?start=${date}&before=${shiftDate(date,1)}&limit=1`)).items;
}

/**
 * Reads the server's current version of a conflicted edit. The copy on this device may be the one that was refused.
 * Returns nothing for changes that have no comparison: they can only be discarded.
 */
export async function loadConflictReview(op:Mutation,units:UnitPreferences):Promise<ConflictReview|undefined>{
  if(op.kind==='entry')return reviewEntry(op,await savedEntry(op.recordId),units);
  if(op.kind==='food')return reviewFood(op,(await api<{foods:Food[]}>('/foods')).foods,units);
  if(op.kind!=='weight'&&op.kind!=='weight_move')return undefined;
  const {date,sourceDate}=op.data as {date:string;sourceDate?:string};
  const dates=[...new Set([date,sourceDate??date])];
  return reviewWeighIn(op,(await Promise.all(dates.map(weighInOn))).flat(),units);
}
