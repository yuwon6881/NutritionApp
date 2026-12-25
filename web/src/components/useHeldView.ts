import {useRef} from 'react';

/** Keeps the last view on screen while `hold` is true, so a surface on its way out never shows the state behind it. */
export function useHeldView<T>(view:T,hold:boolean):T{
  const last=useRef(view);
  if(!hold)last.current=view;
  return last.current;
}

/**
 * True from the moment a sent scan is delivered until its result opens. The form underneath is already
 * empty by then, and showing it for a few frames reads as if the photo had been lost.
 */
export function useScanHandover(analyzing:boolean,submitted:boolean):boolean{
  const sent=useRef(false);
  if(!analyzing)sent.current=false;
  else if(submitted)sent.current=true;
  return analyzing&&sent.current&&!submitted;
}
