import {useCallback,useEffect,useRef,useState} from 'react';
import {api} from '../../lib/api';
import {openedBodyPage,readSavedBodyPage,saveBodyPage} from '../../lib/savedBodyPage';
import type {BodyPage,BodyRecord} from '../../types';

// The last answers for one account: the Body page opens on what the Dashboard already showed, and both check for
// anything newer behind it. The newest records also stay on the device, for the next launch and for no connection.
let kept:{account:string;all?:BodyPage;photos?:BodyPage}|null=null;

export function useBodyPages(enabled:boolean,account:string,photosOnly=false){
  const list=photosOnly?'photos':'all';
  const [page,setPage]=useState<BodyPage|undefined>(()=>(kept?.account===account?kept[list]:undefined)??(photosOnly?undefined:openedBodyPage(account)));
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const current=useRef(page);
  const fresh=useRef(false);
  const request=useRef(0);
  const running=useRef(false);
  const opening=useRef<Promise<void>>(undefined);

  const load=useCallback(async(refresh=false,limit=20):Promise<BodyRecord[]>=>{
    if(running.current&&!refresh)return [];
    const previous=current.current;
    if(!refresh&&!previous?.nextCursor)return [];
    const id=++request.current;
    running.current=true;
    setLoading(true);
    setError('');
    try{
      const minimum=refresh?previous?.records.length??0:0;
      let cursor=refresh?null:previous!.nextCursor;
      let result:BodyPage;
      let newest:BodyPage|undefined;
      const incoming=new Map<string,BodyRecord>();
      do{
        const query=new URLSearchParams({limit:String(Math.max(limit,Math.min(100,minimum-incoming.size)))});
        if(photosOnly)query.set('photosOnly','true');
        if(cursor)query.set('cursor',cursor);
        result=await api<BodyPage>('/body-records?'+query);
        if(id!==request.current)return [];
        newest??=result;
        result.records.forEach(record=>incoming.set(record.id,record));
        if(cursor&&result.nextCursor===cursor)throw new Error('The next page could not be loaded.');
        cursor=result.nextCursor;
      }while(cursor&&incoming.size<minimum);
      const records=new Map((refresh?[]:previous!.records).map(record=>[record.id,record]));
      incoming.forEach(record=>records.set(record.id,record));
      current.current={...result,records:[...records.values()]};
      setPage(current.current);
      fresh.current=true;
      kept={...(kept?.account===account?kept:null),account,[list]:current.current};
      if(refresh&&!photosOnly)void saveBodyPage(account,newest).catch(()=>{/* The next launch waits for the server instead. */});
      return [...incoming.values()];
    }catch(ex){
      // What the device holds comes first, so its figures are never announced as out of reach.
      await opening.current;
      if(id===request.current)setError((ex as Error).message);
      return [];
    }finally{
      if(id===request.current){running.current=false;setLoading(false);}
    }
  },[photosOnly,account,list]);

  useEffect(()=>{
    if(photosOnly||current.current)return;
    let active=true;
    opening.current=readSavedBodyPage(account).then(saved=>{
      if(!active||!saved||current.current)return;
      current.current=saved;
      setPage(saved);
    }).catch(()=>{/* The server's answer is on its way. */});
    return()=>{active=false;};
  },[account,photosOnly]);
  useEffect(()=>{
    if(enabled&&!fresh.current&&!running.current)void load(true);
  },[enabled,load]);
  useEffect(()=>{
    const refresh=()=>{if(enabled||current.current)void load(true);};
    window.addEventListener('nutrition:body-saved',refresh);
    return()=>window.removeEventListener('nutrition:body-saved',refresh);
  },[enabled,load]);
  useEffect(()=>()=>{++request.current;running.current=false;},[]);

  return {records:page?.records??[],loaded:Boolean(page),hasMore:page?.hasMore??false,loading,error,load};
}
