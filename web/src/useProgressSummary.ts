import {useCallback,useEffect,useRef,useState} from 'react';
import type {NutritionStore} from './useNutritionStore';
import type {ProgressPeriod,ProgressSummary} from './types';
import {progressDataKey} from './lib/progressFreshness';

/** The server's progress summary for one period, retained while a different period loads. */
export function useProgressSummary(store:NutritionStore,period:ProgressPeriod,enabled=true){
  const [error,setError]=useState('');
  const cached=store.local?.progress?.[period];
  const [retained,setRetained]=useState<ProgressSummary|undefined>(cached);
  // Kept while rendering, so a new answer draws the page once.
  if(cached&&cached!==retained)setRetained(cached);
  const activeSummary=cached??retained;
  const isFetching=!cached&&enabled;
  const [loading,setLoading]=useState(isFetching);
  const refreshProgress=store.refreshProgress;
  const request=useRef(0);
  // With this period's figures on screen, a check for newer ones is silent.
  const shown=useRef(false);
  useEffect(()=>{shown.current=Boolean(cached)&&!error;},[cached,error]);
  const load=useCallback(async()=>{
    if(!enabled)return;
    const sequence=++request.current;
    if(!shown.current)setLoading(true);
    try{await refreshProgress(period);if(sequence===request.current)setError('');}
    catch(ex){if(sequence===request.current)setError((ex as Error).message);}
    finally{if(sequence===request.current)setLoading(false);}
  },[enabled,period,refreshProgress]);
  const revision=progressDataKey(store.local?.state);
  useEffect(()=>{void load();return()=>{++request.current;};},[load,revision,store.calendarDate]);
  return {
    summary:activeSummary,
    displayedPeriod:activeSummary?.period??period,
    /** Another period's figures stand in while the asked one loads. A quiet refresh of the same period is not that. */
    outdated:Boolean(activeSummary&&activeSummary.period!==period),
    error,
    loading:enabled&&(loading||(!cached&&!error)),
    retry:load
  };
}
