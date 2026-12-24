import {expect,type APIRequestContext,type BrowserContext,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import type {Mutation} from '../../src/types';
import {seedMobileUser,testOrigin} from './seed';

const headers={Origin:testOrigin,'X-Nutrition-Request':'1'};
export type RecordKind='entry'|'food'|'weight';
export type SavedRecord={id:string;revision:number;deleted:boolean;name?:string;date?:string;calories?:number;kg?:number};

export async function signIn(context:BrowserContext,request:APIRequestContext,username:string){
  await context.addCookies((await seedMobileUser(request,username,[])).cookies);
}

/** A write the open page did not make: another device saving or deleting the same record. */
export async function saveElsewhere(request:APIRequestContext,kind:RecordKind,recordId:string,expectedRevision:number,data:object,remove=false){
  const response=await request.post('/api/sync',{headers,data:{id:randomUUID(),kind,recordId,expectedRevision,data,delete:remove}});
  expect(response.ok(),await response.text()).toBeTruthy();
  return (await response.json()).revision as number;
}

export async function savedRecords(context:BrowserContext,kind:RecordKind):Promise<SavedRecord[]>{
  const state=await (await context.request.get('/api/state')).json();
  return state[({entry:'entries',food:'foods',weight:'weights'} as const)[kind]];
}

export async function savedRecord(context:BrowserContext,kind:RecordKind,id:string):Promise<SavedRecord>{
  return (await savedRecords(context,kind)).find(row=>row.id===id)!;
}

export function nextSave(page:Page,kind:Mutation['kind']){
  return page.waitForResponse(response=>response.url().endsWith('/api/sync')&&response.request().method()==='POST'&&response.request().postDataJSON().kind===kind);
}

/** Puts edits made earlier in this device's queue, so the server itself decides which of them conflict. */
export async function openWithQueuedEdits(page:Page,context:BrowserContext,edits:Omit<Mutation,'id'>[]){
  const account=(await (await context.request.get('/api/auth/me')).json()).id as string;
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Dashboard',exact:true})).toBeVisible();
  const queue=edits.map(edit=>({...edit,id:randomUUID()}));
  await page.evaluate(async({account,queue})=>{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const opening=indexedDB.open('nutrition-local');
      opening.onsuccess=()=>resolve(opening.result);
      opening.onerror=()=>reject(opening.error);
    });
    await new Promise<void>((resolve,reject)=>{
      const write=db.transaction('mutations','readwrite');
      write.objectStore('mutations').put({queue,conflicts:[]},account);
      write.oncomplete=()=>resolve();
      write.onerror=()=>reject(write.error);
    });
    db.close();
  },{account,queue});
  await page.reload();
}
