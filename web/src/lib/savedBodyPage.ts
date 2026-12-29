import type {BodyPage} from '../types';
import {bodyPageKey} from './localDataRemoval';
import {database,idbGet,idbPut} from './local';
import {sameAnswer} from './sameAnswer';

/** The newest Body records as this device last read them: measurements and which photos exist, never a photo itself. */
export async function readSavedBodyPage(account:string):Promise<BodyPage|undefined>{
  const saved=await idbGet<BodyPage>(await database(),'meta',bodyPageKey(account));
  return Array.isArray(saved?.records)?saved:undefined;
}

export async function saveBodyPage(account:string,page:BodyPage):Promise<void>{
  if(sameAnswer(await readSavedBodyPage(account),page))return;
  await idbPut(await database(),'meta',page,bodyPageKey(account));
}
