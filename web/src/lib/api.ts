import { integrationGeneration, signalIntegrationPending } from './integrationDispatch';
import {fetchWithAvailabilityRecovery} from './availabilityRecovery';

const recoverablePath=(path:string)=>['/auth/me','/bootstrap','/training/summary','/notifications/status','/integrations/google-health/sync','/integrations/google-health/sync-data'].includes(path.split('?')[0]);
// A product read changes nothing, so a short paced refusal is waited out behind the loading review
// instead of failing it; a wait longer than the request deadline is still reported.
const retryablePath=(path:string)=>recoverablePath(path)||path.startsWith('/foods/barcode/');

export class ApiError extends Error {
  constructor(message:string, public status:number, public retryAfterMs:number|null=null, public retryAt:number|null=null){super(message);}
}

const cooldowns=new Map<string,{retryAt:number;message:string}>();
export function clearApiCooldowns(){cooldowns.clear();}
let accountScope:string|undefined;
export function setApiAccount(account:string|null|undefined){accountScope=account??undefined;}
export function accountHeaders(path:string):Record<string,string>{
  return accountScope&&path!=='/auth/me'?{'X-Nutrition-Account':accountScope}:{};
}

function rateLimitKey(path:string){
  if(path.startsWith('/foods/search')||path.startsWith('/foods/barcode/'))return 'food-lookup';
  if(path.split('?')[0]==='/scans'||/^\/scans\/[^/]+\/process$/.test(path))return 'scans';
  return path.split('?')[0];
}

function checkCooldown(path:string){
  const key=rateLimitKey(path);
  const cooldown=cooldowns.get(key);
  if(!cooldown)return;
  const remaining=cooldown.retryAt-Date.now();
  if(remaining>0)throw new ApiError(cooldown.message+` Retry in ${Math.ceil(remaining/1000)} seconds.`,429,remaining,cooldown.retryAt);
  cooldowns.delete(key);
}

function retryAfterHeader(raw:string|null):number|null{
  if(raw===null)return null;
  if(/^\d+$/.test(raw))return Number(raw)*1000;
  const parsedDate=Date.parse(raw);
  return Number.isFinite(parsedDate)?Math.max(0,parsedDate-Date.now()):null;
}

async function responseError(path:string,response:Response):Promise<never>{
  let message=[429,502,503,504].includes(response.status)?'The service is temporarily unavailable. Try again shortly.':'The service could not complete this request.';
  try{message=(await response.json()).message??message;}catch{/* non-JSON gateway response */}
  const stated=retryAfterHeader(response.headers.get('Retry-After'));
  // A 503 may state when the service expects to be back; callers pace their retry on it, but only
  // a 429 sets a client cooldown.
  if(response.status!==429)throw new ApiError(message,response.status,stated,stated===null?null:Date.now()+stated);
  const retryAfterMs=stated??(recoverablePath(path)?5000:60000);
  const retryAt=Date.now()+retryAfterMs;
  cooldowns.set(rateLimitKey(path),{retryAt,message});
  throw new ApiError(message,429,retryAfterMs,retryAt);
}

/** The browser's own words for a lost connection ("Failed to fetch") mean nothing to a reader; the type still tells callers what it was. */
function unreachable(error:unknown):never{
  if(error instanceof TypeError)throw new TypeError('Could not reach Nutrition. Check your connection and try again.',{cause:error});
  throw error;
}

// AI work (scan processing) outlives the ordinary request budget.
const requestTimeoutMs=(path:string)=>path==='/scans?inline=true'||path.includes('/process')?120000
  :path==='/integrations/google-health/sync'?15000:20000;

export interface ApiFetchOptions {
  headers?: Record<string, string>;
  signal?: AbortSignal;
  allowNotModified?: boolean;
  skipAvailabilityRetry?: boolean;
}

export async function api<T>(path:string,body?:unknown,method?:'GET'|'POST'|'DELETE',options?:ApiFetchOptions):Promise<T>{
  checkCooldown(path);
  const integrationEpoch = integrationGeneration();
  const selectedMethod=method??(body===undefined?'GET':'POST');

  const signal=options?.signal;
  const customHeaders=options?.headers??{};
  const response=await fetchWithAvailabilityRecovery('/api'+path,{
    method:selectedMethod,
    credentials:'same-origin',
    cache:'no-store',
    signal,
    headers:{'Content-Type':'application/json','X-Nutrition-Request':'1',...accountHeaders(path),...(selectedMethod==='GET'?{}:{'X-Fitness-Integration-Dispatch':'deferred'}),...customHeaders},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  },!options?.skipAvailabilityRetry&&retryablePath(path),requestTimeoutMs(path)).catch(unreachable);
  if(response.status===304)return null as T;
  if(!response.ok){
    await responseError(path,response);
  }
  const data=response.status===204?undefined as T:await response.json();
  if(response.headers.get('X-Fitness-Integration-Pending')==='1')signalIntegrationPending(integrationEpoch);
  return data;
}

export async function apiWithMeta<T>(path:string,options?:ApiFetchOptions & { body?: unknown; method?: 'GET'|'POST'|'DELETE' }):Promise<{ data: T | null; notModified: boolean; etag: string | null }>{
  checkCooldown(path);
  const integrationEpoch = integrationGeneration();
  const selectedMethod=options?.method??(options?.body===undefined?'GET':'POST');

  const signal=options?.signal;
  const customHeaders=options?.headers??{};
  const response=await fetchWithAvailabilityRecovery('/api'+path,{
    method:selectedMethod,
    credentials:'same-origin',
    cache:'no-store',
    signal,
    headers:{'Content-Type':'application/json','X-Nutrition-Request':'1',...accountHeaders(path),...(selectedMethod==='GET'?{}:{'X-Fitness-Integration-Dispatch':'deferred'}),...customHeaders},
    ...(options?.body===undefined?{}:{body:JSON.stringify(options.body)})
  },!options?.skipAvailabilityRetry&&retryablePath(path),requestTimeoutMs(path)).catch(unreachable);
  const etag=response.headers.get('ETag');
  if(response.status===304)return { data: null, notModified: true, etag };
  if(!response.ok){
    await responseError(path,response);
  }
  const data=response.status===204?undefined as T:await response.json();
  if(response.headers.get('X-Fitness-Integration-Pending')==='1')signalIntegrationPending(integrationEpoch);
  return { data, notModified: false, etag };
}
