import {useCallback,useMemo,useRef,useState} from 'react';

/** The server confirmed the figures this recently: another look at them needs no sign. */
const CONFIRMED_FOR_MS=5*60_000;
/** A quick answer needs no sign either; the top bar's own indicator waits as long. */
const SIGN_DELAY_MS=300;

/**
 * Whether what is on screen is a saved copy the server has not confirmed yet. A launch and a return after a long
 * absence show the copy at once and check it behind; ordinary saves and polls never count as such a check.
 */
export function useServerCheck(){
  const [checking,setChecking]=useState(false);
  /** The server answered for what is on screen, or could not be reached to ask. */
  const [answered,setAnswered]=useState(false);
  const confirmedAt=useRef(0);
  const checks=useRef(0);

  const restart=useCallback(()=>{
    confirmedAt.current=0;
    setAnswered(false);
  },[]);
  /** Runs a read that settles what is shown. It resolves to whether the server confirmed it. */
  const check=useCallback(async(read:()=>Promise<boolean>)=>{
    const known=Date.now()-confirmedAt.current<CONFIRMED_FOR_MS;
    if(!known)setAnswered(false);
    const timer=known?undefined:setTimeout(()=>setChecking(true),SIGN_DELAY_MS);
    checks.current+=1;
    try{
      if(await read())confirmedAt.current=Date.now();
    }finally{
      clearTimeout(timer);
      checks.current-=1;
      if(!checks.current){setChecking(false);setAnswered(true);}
    }
  },[]);
  return useMemo(()=>({checking,answered,check,restart}),[checking,answered,check,restart]);
}
