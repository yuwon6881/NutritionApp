import {useEffect,useRef,type RefObject} from 'react';
import {motionTiming} from './Motion';

const COMPACT='(max-width: 639px)';
const DISMISS_SHARE=.28;
const DISMISS_SPEED=.55;

const reducedMotion=()=>!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Behaviour of an open dialog's surface: hairlines that appear only where content runs under the header or
 * the action row, a height that eases when the step inside changes size, and pull-down to close on phones.
 */
export function useModalSurface({surface,present,open,canDismiss,onDismiss}:{
  surface:RefObject<HTMLDivElement|null>;
  present:boolean;
  open:boolean;
  /** False while closing needs an answer first: the sheet then springs back before `onDismiss` asks. */
  canDismiss:boolean;
  onDismiss?:()=>void;
}){
  const dismiss=useRef({canDismiss,onDismiss});
  useEffect(()=>{dismiss.current={canDismiss,onDismiss};});

  useEffect(()=>{
    const element=surface.current;
    const body=element?.querySelector<HTMLElement>(':scope > .modal-content > .modal-body');
    if(!present||!element||!body)return;
    let height=0;
    let resizing:Animation|undefined;
    const edges=()=>{
      element.toggleAttribute('data-scrolled',body.scrollTop>1);
      element.toggleAttribute('data-more',body.scrollHeight-body.clientHeight-body.scrollTop>1);
    };
    const measure=()=>{
      edges();
      if(resizing)return;
      const next=element.offsetHeight;
      const previous=height;
      height=next;
      // Typing that wraps a line is not a step change; only a real change of content eases.
      if(!previous||Math.abs(next-previous)<28||reducedMotion()||document.documentElement.dataset.keyboard==='open')return;
      resizing=element.animate([{height:`${previous}px`},{height:`${next}px`}],{...motionTiming('--motion-panel',240),fill:'none'});
      resizing.onfinish=resizing.oncancel=()=>{resizing=undefined;height=element.offsetHeight;edges();};
    };
    const observer=new ResizeObserver(measure);
    observer.observe(body);
    // The content's own box changes when the surface is already at its limit.
    const contents=new MutationObserver(edges);
    contents.observe(body,{childList:true,subtree:true});
    body.addEventListener('scroll',edges,{passive:true});
    const forget=()=>{height=0;};
    window.addEventListener('resize',forget);
    return()=>{
      observer.disconnect();contents.disconnect();resizing?.cancel();
      body.removeEventListener('scroll',edges);
      window.removeEventListener('resize',forget);
    };
  },[surface,present]);

  useEffect(()=>{
    const element=surface.current;
    const header=element?.querySelector<HTMLElement>(':scope > .modal-content > .modal-header');
    if(!present||!open||!element||!header)return;
    element.style.removeProperty('--sheet-offset');
    let drag:{id:number;startY:number;y:number;at:number;speed:number}|undefined;
    let frame:number|undefined;
    const paint=()=>{
      frame=undefined;
      if(!drag)return;
      const pulled=drag.y-drag.startY;
      // Upwards, and when closing must ask first, the sheet resists instead of following.
      const offset=pulled<0?0:dismiss.current.canDismiss?pulled:pulled/(1+pulled/140);
      element.style.setProperty('--sheet-offset',`${offset}px`);
    };
    const down=(event:PointerEvent)=>{
      if(event.pointerType==='mouse'||!event.isPrimary||!dismiss.current.onDismiss||!window.matchMedia(COMPACT).matches)return;
      if(event.target instanceof Element&&event.target.closest('button'))return;
      drag={id:event.pointerId,startY:event.clientY,y:event.clientY,at:event.timeStamp,speed:0};
      header.setPointerCapture(event.pointerId);
      element.toggleAttribute('data-dragging',true);
    };
    const move=(event:PointerEvent)=>{
      if(drag?.id!==event.pointerId)return;
      const elapsed=Math.max(1,event.timeStamp-drag.at);
      drag.speed=(event.clientY-drag.y)/elapsed;
      drag.y=event.clientY;drag.at=event.timeStamp;
      frame??=window.requestAnimationFrame(paint);
    };
    const settle=(event:PointerEvent,cancelled:boolean)=>{
      if(drag?.id!==event.pointerId)return;
      const pulled=drag.y-drag.startY;
      const close=!cancelled&&pulled>24&&(pulled>element.offsetHeight*DISMISS_SHARE||drag.speed>DISMISS_SPEED);
      if(frame!==undefined){window.cancelAnimationFrame(frame);paint();}
      drag=undefined;frame=undefined;
      element.removeAttribute('data-dragging');
      const {canDismiss:allowed,onDismiss:request}=dismiss.current;
      // A dismissed sheet leaves from where the finger let go; any other returns to rest.
      if(!(close&&allowed))element.style.setProperty('--sheet-offset','0px');
      if(close)request?.();
    };
    const up=(event:PointerEvent)=>settle(event,false);
    const cancel=(event:PointerEvent)=>settle(event,true);
    header.addEventListener('pointerdown',down);
    header.addEventListener('pointermove',move);
    header.addEventListener('pointerup',up);
    header.addEventListener('pointercancel',cancel);
    return()=>{
      if(frame!==undefined)window.cancelAnimationFrame(frame);
      element.removeAttribute('data-dragging');
      header.removeEventListener('pointerdown',down);
      header.removeEventListener('pointermove',move);
      header.removeEventListener('pointerup',up);
      header.removeEventListener('pointercancel',cancel);
    };
  },[surface,present,open]);
}
