import {ApiError, api} from './api';
import type {AiEstimate} from '../types';
import {parseAiEstimate} from './logFood';
import {estimateAlertHeaders} from './push/estimateAlerts';

export type FoodScanMode='photo'|'label'|'description';
export type FoodScanStatus='captured'|'submitted'|'review'|'failed';

export interface FoodScanDraft {
  version:1;
  id:string;
  date:string;
  mode:FoodScanMode;
  description:string;
  imageBase64:string|null;
  status:FoodScanStatus;
  resultJson?:string|null;
  error?:string|null;
  pendingBarcode?:{code:string;purpose:'log'|'recipe'};
  updatedAt?:number;
  /** When the photo/description was first captured, before any upload attempt. Logged
   * meal time is derived from this, not from whenever a delayed AI review completes. */
  capturedAt?:number;
  /** The diary time slot the scan was started from; it outranks the moment of capture. */
  mealTime?:string;
}

export interface FoodScanJob {
  id:string;
  status:string;
  resultJson?:string|null;
  error?:string|null;
  background?:boolean;
}

export type ScanApi=<T>(path:string,body?:unknown,method?:'GET'|'POST'|'DELETE')=>Promise<T>;

function scanInput(draft:FoodScanDraft){
  return {id:draft.id,mode:draft.mode,description:draft.description,imageBase64:draft.imageBase64};
}

function submitFoodScan(draft:FoodScanDraft,request:ScanApi):Promise<FoodScanJob>{
  const path=draft.mode==='description'&&draft.imageBase64===null?'/scans?inline=true':'/scans';
  return request<FoodScanJob>(path,scanInput(draft),'POST');
}

export async function getOrCreateFoodScanJob(draft:FoodScanDraft,request:ScanApi=api):Promise<FoodScanJob>{
  try{
    return await request<FoodScanJob>(`/scans/${encodeURIComponent(draft.id)}`);
  }catch(error){
    if(!(error instanceof ApiError)||error.status!==404)throw error;
  }
  return submitFoodScan(draft,request);
}

export async function resumeFoodScanJob(
  draft:FoodScanDraft,
  request:ScanApi=api,
  wait:(milliseconds:number)=>Promise<void>=milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds)),
  newSubmission=false,
):Promise<FoodScanJob>{
  let job=newSubmission
    ?await submitFoodScan(draft,request)
    :await getOrCreateFoodScanJob(draft,request);
  if(job.status==='uploading'||(job.status==='failed'&&job.error==='Upload interrupted. Try again.'))
    job=await submitFoodScan(draft,request);
  if(!job.background&&(job.status==='queued'||job.status==='processing'))
    job=await request<FoodScanJob>(`/scans/${encodeURIComponent(draft.id)}/process`,{},'POST');

  for(let attempt=0;attempt<50&&['uploading','queued','processing'].includes(job.status);attempt++){
    await wait(attempt<5?1000:2500);
    job=await request<FoodScanJob>(`/scans/${encodeURIComponent(draft.id)}`);
  }
  return job;
}

const activeScans = new Map<string, Promise<FoodScanJob>>();

export function resumeAccountFoodScan(accountId:string,draft:FoodScanDraft,newSubmission=false):Promise<FoodScanJob>{
  const key=`${accountId}:${draft.id}`;
  const existing=activeScans.get(key);
  if(existing)return existing;
  const request=resumeFoodScanJob(draft,(path,body,method)=>api(path,body,method,{headers:{
    'X-Nutrition-Account':accountId,
    ...(method==='POST'?estimateAlertHeaders(accountId):{}),
  }}),undefined,newSubmission)
    .finally(()=>activeScans.delete(key));
  activeScans.set(key,request);
  return request;
}

export function createFoodScanDraft(input:Omit<FoodScanDraft,'version'|'id'|'status'|'capturedAt'>,id:string=crypto.randomUUID()):FoodScanDraft{
  return {version:1,id,status:'captured',capturedAt:Date.now(),...input};
}

export type FoodScanDraftInput=Pick<FoodScanDraft,'date'|'mode'|'description'|'imageBase64'|'pendingBarcode'>;

export function foodScanDraftForAttempt(
  current:FoodScanDraft|null,
  input:FoodScanDraftInput,
  createId:()=>string=()=>crypto.randomUUID()
):FoodScanDraft{
  const sameInput=current?.date===input.date&&current.mode===input.mode&&current.description===input.description&&
    current.imageBase64===input.imageBase64&&JSON.stringify(current.pendingBarcode??null)===JSON.stringify(input.pendingBarcode??null);
  const confirmedAiFailure=current?.status==='failed'&&current.error!=='Upload interrupted. Try again.';
  if(sameInput&&!confirmedAiFailure)return current!;
  if(current?.status==='captured'&&current.date===input.date)return {...current,...input};
  return createFoodScanDraft(input,createId());
}

export interface FoodScanEstimateResult {
  estimate: AiEstimate;
  requestDraft: FoodScanDraft;
}

export async function requestFoodScanEstimate({
  ready,
  currentDraft,
  date,
  mode,
  description,
  photo,
  pendingBarcode,
  persist,
  settle=persist,
  resumeJob=(draft,newSubmission)=>resumeFoodScanJob(draft,undefined,undefined,newSubmission),
}:{
  ready:boolean;
  currentDraft:FoodScanDraft|null;
  date:string;
  mode:FoodScanMode;
  description:string;
  photo:string|null;
  pendingBarcode?:{code:string;purpose:'log'|'recipe'};
  persist:(draft:FoodScanDraft)=>Promise<void>;
  settle?:(draft:FoodScanDraft)=>Promise<void>;
  resumeJob?:(draft:FoodScanDraft,newSubmission:boolean)=>Promise<FoodScanJob>;
}):Promise<FoodScanEstimateResult>{
  if(!ready)throw new Error('Checking saved scan work on this device. Try again in a moment.');
  const input={date,mode,description,imageBase64:mode==='description'?null:photo,pendingBarcode:pendingBarcode?{...pendingBarcode}:undefined};
  const base=currentDraft?.status==='submitted'&&currentDraft.date===date
    ?currentDraft:foodScanDraftForAttempt(currentDraft,input);
  const useSavedReview=base.status==='review'&&!!base.resultJson;
  if(useSavedReview)return {estimate:parseAiEstimate(base.resultJson!),requestDraft:base};
  if(base.mode!=='description'&&!base.imageBase64)throw new Error('Choose a photo before continuing.');
  const requestDraft:FoodScanDraft={...base,status:'submitted',error:null};
  await persist(requestDraft);
  let job:FoodScanJob;
  try{
    job=await resumeJob(requestDraft,base.status==='captured');
  }catch(ex){
    await settle(foodScanDraftAfterError(requestDraft,ex)).catch(()=>undefined);
    throw ex;
  }
  const completed=foodScanDraftFromJob(requestDraft,job);
  if(completed.status!=='submitted')await settle(completed);
  if(completed.status!=='review')throw new Error(completed.error??'Analysis is still running. You can return to this scan later.');
  return {estimate:parseAiEstimate(completed.resultJson!),requestDraft};
}

export function foodScanDraftAfterError(draft:FoodScanDraft,error:unknown):FoodScanDraft{
  const rejected=error instanceof ApiError&&[400,409,413,422].includes(error.status);
  const message=error instanceof Error?error.message:'AI could not estimate this meal. Try again.';
  return {...draft,status:rejected?'failed':'submitted',error:message};
}

export function foodScanDraftFromJob(requestDraft:FoodScanDraft,job:FoodScanJob):FoodScanDraft{
  if(job.status!=='complete'||!job.resultJson){
    const message=job.error??'AI could not estimate this meal. Try again.';
    return job.status==='failed'||job.status==='complete'?{...requestDraft,status:'failed',error:message}:requestDraft;
  }
  let estimate:AiEstimate;
  try{estimate=parseAiEstimate(job.resultJson);}
  catch(error){return {...requestDraft,status:'failed',resultJson:null,error:error instanceof Error?error.message:'AI returned an invalid estimate. Try again.'};}
  // An unusable result is a confirmed failure: the draft must not stay "submitted" (resuming would
  // replay the same answer) or reach review, so the next attempt starts a fresh scan.
  const foods=Array.isArray(estimate.foods)?estimate.foods:[];
  const emptyReason=estimate.explanation?.trim()||(Array.isArray(estimate.questions)?estimate.questions.filter(Boolean).join(' ').trim():'');
  const unusable=requestDraft.mode==='label'
    ?(foods.length!==1?'The nutrition label must identify exactly one product. Retake the label photo and try again.':null)
    :(foods.length===0?emptyReason||'AI could not identify a food. Add more detail and try again.':null);
  if(unusable){
    return {...requestDraft,status:'failed',resultJson:null,error:unusable};
  }
  return {...requestDraft,status:'review',imageBase64:null,resultJson:job.resultJson,error:null};
}
