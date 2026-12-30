import {useEffect,useRef,useState} from 'react';
import {useReducedMotion} from './Motion';
import {easeOutCubic} from './useIntroProgress';

type Figures=Record<string,number|null>;

/** The figures `t` of the way from one set to another. One that was or becomes unknown changes at once: it has no in-between. */
export function figuresBetween<T extends Figures>(from:T,to:T,t:number):T{
  return Object.fromEntries(Object.entries(to).map(([key,end])=>{
    const start=from[key];
    return [key,start==null||end==null?end:start+(end-start)*t];
  })) as T;
}

/**
 * Drawn figures that move together from what they showed to a new answer, so a card that opened on a saved copy
 * is seen changing instead of being swapped. Only what is drawn follows this; spoken names keep the true figures.
 */
export function useEasedFigures<T extends Figures>(figures:T,duration=650):T{
  const reduced=useReducedMotion();
  const [drawn,setDrawn]=useState(figures);
  const latest=useRef(figures);
  const key=JSON.stringify(figures);
  useEffect(()=>{
    const from=latest.current;
    const put=(next:T)=>{latest.current=next;setDrawn(next);};
    if(JSON.stringify(from)===key)return;
    if(reduced){put(figures);return;}
    let frame=0;
    let started:number|undefined;
    const tick=(now:number)=>{
      started??=now;
      const t=Math.min((now-started)/duration,1);
      put(t<1?figuresBetween(from,figures,easeOutCubic(t)):figures);
      if(t<1)frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return()=>cancelAnimationFrame(frame);
    // The figures themselves are a new object on every render; their values are the key.
  },[key,reduced,duration]);
  return reduced?figures:drawn;
}
