import type {LocalData,Mutation,MutationConflict} from '../types';
import {retireRejectedMutation} from './projection';
import {isViewChoice} from './viewChoice';

const legacyConflictMessage='This saved change needs review before it can be sent.';

function conflictDate(mutation:Mutation):string|null{
  const date=(mutation.data as {date?:unknown}|null)?.date;
  return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)?date:null;
}

export function createMutationConflict(mutation:Mutation,message:string,createdAt:number):MutationConflict{
  const {error:_legacy,...saved}=mutation as Mutation&{error?:string};
  return {id:mutation.id,mutation:saved,message,date:conflictDate(mutation),createdAt};
}

export function retainMutationConflict(local:LocalData,failed:Mutation,message:string,createdAt:number):LocalData{
  // Which view of a card is open is never worth a review; the saved choice stands.
  if(isViewChoice(failed))return {...local,queue:retireRejectedMutation(local.queue,failed)};
  const mutation=local.queue.find(item=>item.id===failed.id)??failed;
  const queue=local.queue.filter(item=>item.id!==failed.id);
  if(local.conflicts?.some(conflict=>conflict.id===mutation.id))return queue.length===local.queue.length?local:{...local,queue};
  return {...local,queue,conflicts:[...(local.conflicts??[]),createMutationConflict(mutation,message,createdAt)]};
}

/** Finds saved work that an earlier version held for review in a form this version no longer uses. */
export function hasOutdatedConflicts(queue:readonly Mutation[],conflicts:readonly MutationConflict[]):boolean{
  return conflicts.some(conflict=>isViewChoice(conflict.mutation))||queue.some(isLegacyConflict);
}

function isLegacyConflict(mutation:Mutation):boolean{
  const error=(mutation as Mutation&{error?:unknown}).error;
  return typeof error==='string'&&error.toLowerCase().includes('conflict');
}

export function extractLegacyMutationConflicts(queue:Mutation[],conflicts:MutationConflict[],createdAt:number){
  const existing=new Set(conflicts.map(conflict=>conflict.id));
  const pending:Mutation[]=[];
  // Earlier versions asked for a review when two devices picked different views of the same card.
  const next=conflicts.filter(conflict=>!isViewChoice(conflict.mutation));
  let moved=0;
  for(const mutation of queue){
    if(!isLegacyConflict(mutation)){pending.push(mutation);continue;}
    moved++;
    if(!existing.has(mutation.id)&&!isViewChoice(mutation)){
      next.push(createMutationConflict(mutation,legacyConflictMessage,createdAt));
      existing.add(mutation.id);
    }
  }
  return {queue:pending,conflicts:next,moved};
}

export function indexConflictsByDate(conflicts:readonly MutationConflict[]):[string,MutationConflict[]][]{
  const grouped=new Map<string,MutationConflict[]>();
  for(const conflict of conflicts){
    const key=conflict.date??'undated';
    const entries=grouped.get(key);
    if(entries)entries.push(conflict);else grouped.set(key,[conflict]);
  }
  return [...grouped.entries()].sort(([left],[right])=>right.localeCompare(left));
}

/** What applying a reviewed edit sends: the record and the exact revision the user was shown. */
export type ConflictRetry=Pick<Mutation,'kind'|'recordId'|'expectedRevision'|'data'>;

/** The records an edit writes. A date holds one weigh-in, so weigh-ins also count by date. */
function touchedRecords({kind,recordId,data}:ConflictRetry):string[]{
  if(kind!=='weight'&&kind!=='weight_move')return [`${kind}:${recordId}`];
  const {date,sourceDate,destinationId}=(data??{}) as {date?:string;sourceDate?:string;destinationId?:string};
  return [recordId,destinationId,date,sourceDate].filter(Boolean).map(key=>`weight:${key}`);
}

export function reapplyConflict(local:LocalData,id:string,reviewed:ConflictRetry,retryId:string):LocalData{
  const conflict=local.conflicts?.find(item=>item.id===id);
  if(!conflict||conflict.mutation.delete)throw new Error('This edit is no longer available for retry.');
  const touched=new Set(touchedRecords(reviewed));
  if(local.queue.some(item=>touchedRecords(item).some(key=>touched.has(key))))
    throw new Error('Another edit of the same record is pending. Wait for it to sync before retrying.');
  return {...resolveMutationConflicts(local,[id]),queue:[...local.queue,{id:retryId,...reviewed,delete:false}]};
}

export function resolveMutationConflicts(local:LocalData,ids:readonly string[]):LocalData{
  const conflicts=local.conflicts??[];
  if(!conflicts.length||!ids.length)return local;
  const selected=new Set(ids);
  const remaining=conflicts.filter(conflict=>!selected.has(conflict.id));
  return remaining.length===conflicts.length?local:{...local,conflicts:remaining};
}