import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import {barSlotWidth,fitSlotWidth,revealScrollLeft,visibleBarCount,visibleRange} from '../../lib/barChart';
import {MEDIUM_MIN_WIDTH} from '../../lib/breakpoints';
import {useFrameTask} from './useFrameTask';
import {useWindowTier} from './useWindowTier';

export type BarViewportEdges={back:boolean;forward:boolean;first:number;last:number};

/**
 * Room at both ends of a day axis. A day can be as narrow as 5 px, so without it the first and
 * last points would be cut in half by the edge of the plot.
 */
const DAY_AXIS_INSET=8;

const reducedMotion=()=>typeof window!=='undefined'&&!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Horizontal viewport for a bar series. Each window tier shows a fixed number
 * of bars, or the tier below's when the chart shares its row; longer series scroll natively (finger on touch screens, arrow
 * buttons on wider windows). Several scrollers may attach — stacked charts of
 * the same series — and they stay aligned. A new series opens on its latest
 * bar; `useRevealBar` keeps the selected bar in view. With `minSlot` the series is a
 * continuous axis instead: it fits the viewport whenever each slot keeps that width.
 */
export function useBarViewport(count:number,minSlot?:number,seriesKey=''){
  const tier=useWindowTier();
  const [width,setWidth]=useState(0);
  // Beside another card a wide window still leaves a chart a tablet's width, so it takes a tablet's bars.
  const visible=visibleBarCount(tier==='expanded'&&width>0&&width<MEDIUM_MIN_WIDTH?'medium':tier);
  const scrollers=useRef(new Set<HTMLDivElement>());
  // Positions this hook wrote to a follower: its echoed scroll event must not be mirrored back.
  const driven=useRef(new Map<HTMLDivElement,number>());
  const anchored=useRef('');
  const revealed=useRef(Math.max(0,count-1));
  const [edges,setEdges]=useState<BarViewportEdges>({back:false,forward:false,first:0,last:Math.max(0,count-1)});
  const inset=minSlot===undefined?0:DAY_AXIS_INSET;
  const slot=minSlot===undefined?barSlotWidth(width,count,visible):fitSlotWidth(width-2*inset,count,minSlot);
  const contentWidth=slot?slot*count+2*inset:0;

  const readEdges=useFrameTask((element:HTMLDivElement)=>{
    const {scrollLeft,clientWidth,scrollWidth}=element;
    const range=visibleRange(scrollLeft-inset,clientWidth,slot,count);
    setEdges(previous=>{
      const next={back:scrollLeft>1,forward:scrollLeft+clientWidth<scrollWidth-1,...range};
      return previous.back===next.back&&previous.forward===next.forward&&previous.first===next.first&&previous.last===next.last?previous:next;
    });
  });

  const attach=useCallback((element:HTMLDivElement|null)=>{
    if(!element)return;
    scrollers.current.add(element);
    const measure=()=>{if(element.clientWidth>0)setWidth(element.clientWidth);};
    const observer=new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return()=>{observer.disconnect();scrollers.current.delete(element);};
  },[]);

  const settle=useCallback(()=>{
    const source=scrollers.current.values().next().value;
    if(source){readEdges.schedule(source);readEdges.flush();}
  },[readEdges]);

  const reveal=useCallback((index:number)=>{
    revealed.current=index;
    if(!slot)return;
    for(const element of scrollers.current){
      const next=revealScrollLeft(index,slot,element.scrollLeft,element.clientWidth,inset);
      if(next!==null)element.scrollLeft=next;
    }
    settle();
  },[slot,settle,inset]);

  // A new series or tier opens on the latest bar; a resize keeps the selected bar in view.
  useLayoutEffect(()=>{
    if(!slot)return;
    const key=`${seriesKey}:${count}:${minSlot??visible}`;
    if(anchored.current===key){reveal(revealed.current);return;}
    anchored.current=key;
    for(const element of scrollers.current)element.scrollLeft=element.scrollWidth;
    settle();
  },[count,visible,slot,reveal,settle,seriesKey]);

  const onScroll=(event:React.UIEvent<HTMLDivElement>)=>{
    const source=event.currentTarget;
    const expected=driven.current.get(source);
    if(expected!==undefined){
      driven.current.delete(source);
      // Mirroring this echo back would rewrite the scroller the person or a smooth page-scroll is driving, and cancel its animation.
      if(Math.abs(source.scrollLeft-expected)<=.5){readEdges.schedule(source);return;}
    }
    for(const element of scrollers.current){
      if(element!==source&&Math.abs(element.scrollLeft-source.scrollLeft)>.5){
        driven.current.set(element,source.scrollLeft);
        element.scrollLeft=source.scrollLeft;
      }
    }
    readEdges.schedule(source);
  };

  /** Move about one screen of bars, keeping one bar of overlap for context. */
  const scrollPage=(direction:-1|1)=>{
    const element=scrollers.current.values().next().value;
    if(!element||!slot)return;
    const bars=Math.max(1,Math.floor(element.clientWidth/slot)-1);
    element.scrollBy({left:direction*bars*slot,behavior:reducedMotion()?'instant':'smooth'});
  };

  return {
    slot,
    /** Where the first slot starts; a day axis keeps a little room before it and after the last. */
    inset,
    /** The middle of a slot, in plot coordinates. */
    center:(index:number)=>inset+slot*(index+.5),
    contentWidth,
    scrollable:contentWidth>width+1,
    edges,
    reveal,
    scrollPage,
    scrollerProps:{ref:attach,onScroll},
  };
}

export type BarViewport=ReturnType<typeof useBarViewport>;

/**
 * Keep the selected bar on screen when the keyboard or a tap moves the selection.
 * Only a changed index scrolls: a new series briefly keeps its old index before
 * the scrub resets it, and that stale index must not pull the view off the latest bar.
 */
export function useRevealBar(viewport:BarViewport,index:number){
  const {reveal}=viewport;
  const previous=useRef(index);
  useLayoutEffect(()=>{
    if(previous.current===index)return;
    previous.current=index;
    reveal(index);
  },[reveal,index]);
}
