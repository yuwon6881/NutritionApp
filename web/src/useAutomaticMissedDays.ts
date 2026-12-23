import {useEffect,useMemo} from 'react';
import type {NutritionStore} from './useNutritionStore';
import {useAsyncAction} from './components/ui/useAsyncAction';
import {today} from './lib/format';
import {automaticMissingDays,dayDecisions} from './lib/loggingDay';

const none:string[]=[];

/** Applies the account's saved answer for unlogged days, whichever page is open. */
export function useAutomaticMissedDays(store:NutritionStore,enabled:boolean){
  const {run,pending}=useAsyncAction();
  const state=enabled?store.state:undefined;
  const current=today(state?.profile?.timeZone);
  const action=state?.settings?.missingDayAction??'ask';
  const dates=useMemo(()=>state?automaticMissingDays(state,current,action):none,[state,current,action]);
  useEffect(()=>{
    if(action==='ask'||dates.length===0||pending)return;
    void run(async()=>{await store.mutateMany(dayDecisions(store.state!,dates,action));});
  },[action,dates,pending,run,store]);
}
