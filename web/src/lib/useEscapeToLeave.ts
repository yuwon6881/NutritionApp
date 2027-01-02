import {useEffect,useRef} from 'react';

/** While `active`, Escape leaves a page mode such as selection. An open dialog keeps its own Escape. */
export function useEscapeToLeave(active:boolean,onLeave:()=>void){
  const latest=useRef(onLeave);
  useEffect(()=>{latest.current=onLeave;},[onLeave]);
  useEffect(()=>{
    if(!active)return;
    const onKeyDown=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('[role="dialog"]'))latest.current();
    };
    window.addEventListener('keydown',onKeyDown);
    return()=>window.removeEventListener('keydown',onKeyDown);
  },[active]);
}
