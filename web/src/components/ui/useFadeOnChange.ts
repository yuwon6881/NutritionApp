import {useEffect,useRef} from 'react';
import {motionTiming,useReducedMotion} from './Motion';

/** Text that is replaced by a newer answer comes in with a short fade; it is readable from the first frame. */
export function useFadeOnChange<T extends HTMLElement>(text:string,enabled=true){
  const element=useRef<T>(null);
  const shown=useRef<string|undefined>(undefined);
  const reduced=useReducedMotion();
  useEffect(()=>{
    const changed=shown.current!==undefined&&shown.current!==text;
    shown.current=enabled?text:undefined;
    if(!changed||!enabled||reduced)return;
    const {duration,easing}=motionTiming('--motion-layout',300);
    const animation=element.current?.animate([{opacity:.3},{opacity:1}],{duration,easing});
    return()=>animation?.cancel();
  },[text,enabled,reduced]);
  return element;
}
