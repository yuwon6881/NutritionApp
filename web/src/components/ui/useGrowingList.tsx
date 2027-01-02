import {useEffect,useRef,useState,type RefObject} from 'react';

/** Rows drawn before anyone scrolls: more than two phone screens of them. */
export const FIRST_ROWS=24;
const MORE_ROWS=32;
/** How far under the visible part the next rows are added, so the end is never seen while scrolling. */
const AHEAD='900px 0px';

/** How far a list had been drawn, and which list that was. */
export type ListReach={key:string;rows:number};

/**
 * Draws a long list a screen or two at a time. `key` names what the list shows (its search and filter): another list
 * starts again at the top. An owner that outlives the list passes `memory`, so coming back finds as many rows as were left
 * and the scroll position still exists.
 */
export function useGrowingList(total:number,key:string,memory?:RefObject<ListReach|null>){
  const [reach,setReach]=useState<ListReach>(()=>memory?.current?.key===key?memory.current:{key,rows:FIRST_ROWS});
  const observes=typeof IntersectionObserver!=='undefined';
  const rows=observes?reach.key===key?reach.rows:FIRST_ROWS:total;
  const hasMore=rows<total;
  const end=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(memory)memory.current={key,rows};},[memory,key,rows]);
  useEffect(()=>{
    const element=end.current;
    if(!hasMore||!element)return;
    // The dialog scrolls, not the page, and only its own scroller can look ahead.
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting))setReach({key,rows:rows+MORE_ROWS});
    },{root:element.closest('.modal-body'),rootMargin:AHEAD});
    observer.observe(element);
    return()=>observer.disconnect();
  },[hasMore,key,rows]);
  return {rows,end:hasMore?<div ref={end} className="list-end" aria-hidden="true"/>:null};
}
