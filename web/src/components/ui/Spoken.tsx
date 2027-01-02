import {useEffect,useState} from 'react';

// Long enough for a screen reader to pick the words up; afterwards they would only be met a second time.
const KEPT_FOR=4000;

/**
 * Says something once to a screen reader, as it happens. The region is there before its words are, because one that
 * arrives together with them is often not read, and it is empty again soon after.
 */
export function Spoken({text}:{text:string}){
  const [said,setSaid]=useState('');
  useEffect(()=>{
    setSaid(text);
    if(!text)return;
    const timer=window.setTimeout(()=>setSaid(''),KEPT_FOR);
    return()=>window.clearTimeout(timer);
  },[text]);
  return <p className="sr-only" role="status">{said}</p>;
}
