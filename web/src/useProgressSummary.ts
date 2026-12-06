import {useCallback,useEffect,useRef,useState} from 'react';
import type {NutritionStore} from './useNutritionStore';
import type {ProgressPeriod,ProgressSummary} from './types';
import {progressDataKey} from './lib/progressFreshness';

/** The server's progress summary for one period, retained while a different period loads. */
export function useProgressSummary(store:NutritionStore,period:ProgressPeriod,enabled=true){
  const [error,setError]=useState('');
  const cached=store.local?.progress?.[period];
  const [retained,setRetained]=useState<ProgressSummary|undefined>(cached);
  useEffect(()=>{
    if(cached)setRetained(cached);
  },[cached]);
  // Never label retained data with a different historical range.
  const switchingRange=period.startsWith('range:')||retained?.period.startsWith('range:');
  const activeSummary=cached??(switchingRange&&retained?.period!==period?undefined:retained);
  const isFetching=!cached&&enabled;
  const [loading,setLoading]=useState(isFetching);
  const refreshProgress=store.refreshProgress;
  const request=useRef(0);
  const load=useCallback(async()=>{
    if(!enabled)return;
    const sequence=++request.current;
    setLoading(true);
    try{await refreshProgress(period);if(sequence===request.current)setError('');}
    catch(ex){if(sequence===request.current)setError((ex as Error).message);}
    finally{if(sequence===request.current)setLoading(false);}
  },[enabled,period,refreshProgress]);
  const revision=progressDataKey(store.local?.state);
  useEffect(()=>{void load();return()=>{++request.current;};},[load,revision,store.calendarDate]);
  return {
    summary:activeSummary,
    displayedPeriod:activeSummary?.period??period,
    error,
    loading:enabled&&(loading||(!cached&&!error)),
    retry:load
  };
}
