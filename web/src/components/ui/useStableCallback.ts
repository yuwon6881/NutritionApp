import {useCallback,useLayoutEffect,useRef} from 'react';

/** One function for the life of the component that always runs the newest `callback`, so a memoized row it is passed to is not drawn again. */
export function useStableCallback<Args extends unknown[],Result>(callback:(...args:Args)=>Result):(...args:Args)=>Result{
  const latest=useRef(callback);
  useLayoutEffect(()=>{latest.current=callback;});
  return useCallback((...args:Args)=>latest.current(...args),[]);
}
