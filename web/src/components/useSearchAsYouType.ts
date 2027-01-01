import {useCallback,useEffect,useRef,useState,type RefObject} from 'react';
import type {FoodSearchResult} from '../types';
import {api} from '../lib/api';
import {SEARCH_MAX_LENGTH} from '../lib/searchWords';

/** Wait for a pause in typing: each search counts against the account's food lookup rate limit. */
export const TYPEAHEAD_DELAY_MS=800;
export const TYPEAHEAD_MIN_LENGTH=3;
/** A remembered "nothing found" settles before it shows, so deleting back through earlier words never blinks it. */
export const REMEMBERED_EMPTY_DELAY_MS=400;

export function typeaheadQuery(query:string):string|null{
  const trimmed=query.trim();
  return trimmed.length>=TYPEAHEAD_MIN_LENGTH&&trimmed.length<=SEARCH_MAX_LENGTH?trimmed:null;
}

/**
 * Searches after the person pauses typing; this is the only search trigger
 * besides the keyboard's search key, so a failure is reported through
 * `onError` rather than leaving an empty list. `searching` is true only while a
 * request for the current query is in flight, and a repeated query is answered
 * from memory instead of spending another call. An owner that outlives the
 * search panel passes `cache` so returning to the panel spends no call either.
 * `foundNothing` is true only once a search for the current query has answered with
 * no food at all: never while typing or waiting, and never after a failure.
 */
export type SearchCache=RefObject<Map<string,FoodSearchResult[]>>;

export function useSearchAsYouType({enabled,query,onResults,onError,cache:sharedCache}:{
  enabled:boolean;
  query:string;
  onResults:(results:FoodSearchResult[])=>void;
  onError?:(message:string)=>void;
  cache?:SearchCache;
}){
  const ownCache=useRef(new Map<string,FoodSearchResult[]>());
  const cache=sharedCache??ownCache;
  // The key of the request in flight; comparing it with the current query keeps a superseded
  // request from showing as the current one.
  const [inFlight,setInFlight]=useState<string|null>(null);
  // The key of the last answer that held no food, held until the query changes.
  const [emptyKey,setEmptyKey]=useState<string|null>(null);
  const requests=useRef(new Map<string,{controller:AbortController;promise:Promise<FoodSearchResult[]>}>());
  const onResultsRef=useRef(onResults);
  const search=useCallback((value:string)=>{
    const key=value.trim().toLowerCase();
    const cached=cache.current.get(key);
    if(cached){
      if(!cached.length)setEmptyKey(key);
      return Promise.resolve(cached);
    }
    const existing=requests.current.get(key);
    if(existing)return existing.promise;
    const controller=new AbortController();
    const promise=api<FoodSearchResult[]>('/foods/search?q='+encodeURIComponent(value.trim()),undefined,'GET',{signal:controller.signal})
      .then(results=>{
        if(!controller.signal.aborted){
          cache.current.set(key,results);
          if(cache.current.size>64)cache.current.delete(cache.current.keys().next().value!);
          if(!results.length)setEmptyKey(key);
        }
        return results;
      }).finally(()=>{if(requests.current.get(key)?.promise===promise)requests.current.delete(key);});
    requests.current.set(key,{controller,promise});
    return promise;
  },[cache]);
  const onErrorRef=useRef(onError);
  useEffect(()=>{onResultsRef.current=onResults;onErrorRef.current=onError;});
  // Words that were already there when the panel opened are not being typed, so they wait for no pause.
  const prefilled=useRef<string|null>(query);

  useEffect(()=>{
    const key=query.trim().toLowerCase();
    setEmptyKey(current=>enabled&&current===key?current:null);
    if(prefilled.current!==query)prefilled.current=null;
    for(const [pending,request] of requests.current){
      if(!enabled||pending!==key){request.controller.abort();requests.current.delete(pending);}
    }
    const value=enabled?typeaheadQuery(query):null;
    if(!value){
      if(enabled&&query.trim().length<TYPEAHEAD_MIN_LENGTH){
        onResultsRef.current([]);
      }
      return;
    }
    const cached=cache.current.get(key);
    if(cached){
      onResultsRef.current(cached);
      if(cached.length)return;
      const settle=window.setTimeout(()=>setEmptyKey(key),REMEMBERED_EMPTY_DELAY_MS);
      return()=>window.clearTimeout(settle);
    }
    let active=true;
    const timer=window.setTimeout(()=>{
      setInFlight(key);
      void search(value)
        .then(results=>{
          if(active)onResultsRef.current(results);
        })
        .catch((error:unknown)=>{
          // A superseded request aborts on purpose; only a live query's failure is news.
          if(!active||(error instanceof DOMException&&error.name==='AbortError'))return;
          onErrorRef.current?.(error instanceof Error?error.message:'Food search is unavailable. Try again.');
        })
        .finally(()=>setInFlight(current=>current===key?null:current));
    },prefilled.current===null?TYPEAHEAD_DELAY_MS:0);
    return()=>{active=false;window.clearTimeout(timer);};
  },[enabled,query,search]);
  useEffect(()=>()=>{
    for(const request of requests.current.values())request.controller.abort();
    requests.current.clear();
  },[]);
  const currentKey=query.trim().toLowerCase();
  const searching=enabled&&inFlight!==null&&inFlight===currentKey;
  const foundNothing=enabled&&!searching&&emptyKey!==null&&emptyKey===currentKey;
  return {search,searching,foundNothing};
}
