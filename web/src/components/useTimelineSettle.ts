import {useLayoutEffect,useRef,type RefObject} from 'react';
import {motionTiming,useReducedMotion} from './ui/Motion';

/**
 * Foods that stay on the day slide to their new places when one is added, moved, or deleted, so the list is seen
 * closing up or making room. Places are read from the layout, so scrolling never counts as a move. Another day,
 * another arrangement of the times, or another width is shown in place, and so is a card that only changed its height.
 */
export function useTimelineSettle(list:RefObject<HTMLElement|null>,entries:readonly {id:string;time?:string|null}[],arrangement:string){
  const reduced=useReducedMotion();
  const last=useRef({shown:'',foods:'',places:new Map<string,number>()});
  const slides=useRef(new Set<Animation>());
  useLayoutEffect(()=>{
    const node=list.current;
    if(!node)return;
    const shown=`${arrangement}|${node.offsetWidth}`;
    const foods=entries.map(entry=>`${entry.id}@${entry.time??''}`).join();
    const same=!reduced&&last.current.shown===shown;
    // A row can outlive its day (the hours of a full day do), so a slide still running stops with the day it belongs to.
    if(!same){for(const slide of slides.current)slide.cancel();slides.current.clear();}
    const before=same&&last.current.foods!==foods?last.current.places:undefined;
    const places=new Map<string,number>();
    const settle=(element:HTMLElement,key:string)=>{
      const place=element.offsetTop;
      const by=(before?.get(key)??place)-place;
      places.set(key,place);
      if(!by)return;
      const slide=element.animate([{translate:`0 ${by}px`},{translate:'0 0'}],motionTiming('--motion-layout',300));
      slides.current.add(slide);
      slide.onfinish=()=>{slide.cancel();slides.current.delete(slide);};
    };
    for(const row of node.querySelectorAll<HTMLElement>('[data-time-row]')){
      const time=row.dataset.timeRow!;
      settle(row,time);
      // A card's place counts within its own sitting; the sitting carries it the rest of the way.
      for(const card of row.querySelectorAll<HTMLElement>('[data-entry-id]'))settle(card,`${time}|${card.dataset.entryId}`);
    }
    last.current={shown,foods,places};
  },[list,entries,arrangement,reduced]);
}
