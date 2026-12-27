import type {BodyRecord} from '../../types';
import {useBodyPages} from './useBodyPages';

/** The newest Body records for the Dashboard; null until this account's first answer. */
export function useBodyGlance(account:string):{records:BodyRecord[]|null;error:boolean}{
  const {records,loaded,error}=useBodyPages(true,account);
  return {records:loaded?records:null,error:Boolean(error)};
}
