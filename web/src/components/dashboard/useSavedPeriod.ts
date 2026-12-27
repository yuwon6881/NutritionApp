import {useEffect,useState} from 'react';
import type {NutritionStore} from '../../useNutritionStore';
import type {ProgressPeriod} from '../../types';

/** A history period chosen on this device at once and saved to the account behind it. */
export function useSavedPeriod(store:NutritionStore,key:'weightPeriod'|'energyPeriod'){
  const state=store.state!;
  const saved=state.settings?.[key] as ProgressPeriod|undefined;
  const [period,setPeriod]=useState<ProgressPeriod>(saved??'month');
  useEffect(()=>{if(saved)setPeriod(saved);},[saved]);
  const select=(next:ProgressPeriod)=>{
    setPeriod(next);
    if(next!==saved)void store.mutate({kind:'settings',recordId:state.id,
      expectedRevision:state.settings?.revision??0,data:{[key]:next},delete:false});
  };
  return [period,select] as const;
}
