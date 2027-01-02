import {useCallback,useEffect,useState} from 'react';

/** A brief message that takes itself away after `ms`; an empty message clears it, and the same message twice starts its time again. */
export function useNotice(ms:number):[string,(message:string)=>void]{
  const [notice,setNotice]=useState({message:''});
  useEffect(()=>{
    if(!notice.message)return;
    const timer=window.setTimeout(()=>setNotice({message:''}),ms);
    return()=>window.clearTimeout(timer);
  },[notice,ms]);
  return [notice.message,useCallback((message:string)=>setNotice(current=>message||current.message?{message}:current),[])];
}
