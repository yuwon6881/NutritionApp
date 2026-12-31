import {useLayoutEffect,type RefObject} from 'react';
import {motionTiming,useReducedMotion} from './Motion';

/** Longer than this and the next page was still loading, so the mark has nothing to carry over from. */
const FRESH_MS=600;
let sent:{box:DOMRect;at:number}|null=null;

/** Remembers where a mark stands on the page about to be left. One no longer on screen leaves nothing behind. */
export function sendMark(from:Element|null|undefined){
  const box=from?.getBoundingClientRect();
  sent=box?.width?{box,at:performance.now()}:null;
}

/**
 * The mark pressed on the last page travels to its place on this one, so the page is seen to follow from the press.
 * The page is live meanwhile: only a drawn copy moves, over everything and out of reach of the pointer.
 */
export function useMarkFlight(mark:RefObject<HTMLElement|null>){
  const reduced=useReducedMotion();
  useLayoutEffect(()=>{
    const from=sent,place=mark.current;
    sent=null;
    if(!from||!place||reduced||performance.now()-from.at>FRESH_MS)return;
    // Held still first, and measured before the page's own entrance starts to move it.
    place.dataset.flight='out';
    const to=place.getBoundingClientRect();
    const copy=document.createElement('span');
    copy.className='mark-flight';
    copy.setAttribute('aria-hidden','true');
    Object.assign(copy.style,{left:`${to.left}px`,top:`${to.top}px`,width:`${to.width}px`,height:`${to.height}px`});
    document.body.append(copy);
    const across=from.box.left+from.box.width/2-to.left-to.width/2,down=from.box.top+from.box.height/2-to.top-to.height/2;
    const flight=copy.animate([{transform:`translate(${across}px,${down}px) scale(${from.box.width/to.width})`},{transform:'none'}],motionTiming('--motion-flight',480));
    const land=()=>{copy.remove();place.dataset.flight='landed';};
    flight.onfinish=land;
    return()=>{flight.cancel();land();};
    // Only what was sent to this page as it opened is carried over.
  },[]);
}
