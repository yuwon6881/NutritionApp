import type {BodyPage} from '../types';
import {bodyPageKey} from './localDataRemoval';
import {database,idbGet,idbPut} from './local';
import {sameAnswer} from './sameAnswer';

/** The newest Body records as this device last read them: measurements and which photos exist, never a photo itself. */
export async function readSavedBodyPage(account:string):Promise<BodyPage|undefined>{
  const saved=await idbGet<BodyPage>(await database(),'meta',bodyPageKey(account));
  return Array.isArray(saved?.records)?saved:undefined;
}

let opened:{account:string;page:BodyPage}|undefined;

/** Reads the saved records along with the diary, so the Dashboard's first frame has its Body figures instead of an outline of them. */
export async function openSavedBodyPage(account:string):Promise<void>{
  const page=await readSavedBodyPage(account).catch(()=>undefined);
  opened=page&&{account,page};
}

export const openedBodyPage=(account:string):BodyPage|undefined=>opened?.account===account?opened.page:undefined;

export function forgetOpenedBodyPage():void{opened=undefined;}

export async function saveBodyPage(account:string,page:BodyPage):Promise<void>{
  if(sameAnswer(await readSavedBodyPage(account),page))return;
  await idbPut(await database(),'meta',page,bodyPageKey(account));
}
