import {useEffect} from 'react';
import type {BodyRecord} from '../../types';
import {useBodyPages} from './useBodyPages';

// The last answer for one account, so coming back to the Dashboard shows its figures at once.
let seen:{account:string;records:BodyRecord[]}|null=null;

/** The newest Body records for the Dashboard; null until this account's first answer. */
export function useBodyGlance(account:string):{records:BodyRecord[]|null;error:boolean}{
  const {records,loaded,error}=useBodyPages(true);
  useEffect(()=>{if(loaded)seen={account,records};},[account,loaded,records]);
  return {records:loaded?records:seen?.account===account?seen.records:null,error:Boolean(error)};
}
