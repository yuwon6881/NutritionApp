import {useCallback,useEffect,useId,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {Button} from './Button';
import {useReducedMotion} from './Motion';
import './swipe-carousel.css';

export type CarouselSlide={id:string;ariaLabel:string;content:ReactNode};

/** How long after the user's own change a saved value arriving from elsewhere is treated as a stale echo. */
const echoWindowMs=2000;
/** Saving waits for the swiping to stop, so a burst persists once, where the user landed. */
const saveDelayMs=350;
/** How far a finger must travel past the first or last view before the carousel wraps round. */
const wrapSwipePx=56;

/** Direction (`1` past end, `-1` before start) when a swipe starts and stays at a track boundary. */
export function edgeWrapDirection({dx,dy,startIndex,startScrollLeft,scrollLeft,maxScroll,count}:{dx:number;dy:number;startIndex:number;startScrollLeft:number;scrollLeft:number;maxScroll:number;count:number}):-1|0|1{
  if(count<2||Math.abs(dx)<wrapSwipePx||Math.abs(dx)<Math.abs(dy)*1.5)return 0;
  const tolerance=4;
  if(dx<0&&startIndex===count-1&&startScrollLeft>=maxScroll-tolerance&&scrollLeft>=maxScroll-tolerance)return 1;
  if(dx>0&&startIndex===0&&startScrollLeft<=tolerance&&scrollLeft<=tolerance)return -1;
  return 0;
}

/**
 * True when the touched element handles sideways movement itself: a chart that scrolls its bars, or
 * one that scrubs under the finger. A swipe there belongs to the chart and never wraps the carousel.
 */
function ownsSidewaysTouch(target:EventTarget|null,track:HTMLElement){
  for(let node=target instanceof Element?target:null;node&&node!==track;node=node.parentElement){
    const style=window.getComputedStyle(node);
    if(style.touchAction==='pan-y'||style.touchAction==='none')return true;
    if(node.scrollWidth>node.clientWidth+1&&(style.overflowX==='auto'||style.overflowX==='scroll'))return true;
  }
  return false;
}

/**
 * Related views of one measure inside a single card. A finger swipes between them (CSS scroll
 * snap, so the browser owns the gesture) and the pager under the views (an arrow either side of
 * the position dots) does the same for tap, mouse and keyboard. The views form a loop: past the
 * last comes the first, and before the first the last. Only the visible slide is reachable, and
 * the card is as tall as that slide. Charts keep their own horizontal scrolling: swipe outside the
 * plot to change view.
 */
export function SwipeCarousel({label,slides,className='',toolbar,activeId,onChange}:{label:string;slides:readonly CarouselSlide[];className?:string;toolbar?:ReactNode;activeId?:string;onChange?:(id:string)=>void}){
  const reduced=useReducedMotion();
  const trackRef=useRef<HTMLDivElement>(null);
  const slideRefs=useRef<(HTMLDivElement|null)[]>([]);
  const initialIndex=useMemo(()=>{
    if(!activeId)return 0;
    const i=slides.findIndex(s=>s.id===activeId);
    return i>=0?i:0;
  },[activeId,slides]);
  const [active,setActive]=useState(initialIndex);
  const [height,setHeight]=useState<number>();
  const baseId=useId();
  const activeRef=useRef(active);
  activeRef.current=active;
  const onChangeRef=useRef(onChange);
  onChangeRef.current=onChange;
  const resizingUntil=useRef(0);
  const programmaticUntil=useRef(0);
  const lastWidthRef=useRef(0);
  // The last index this carousel reported or was told about. A late echo of an older saved choice
  // (rapid swiping while settings sync) differs from it and must not pull the view back.
  const reportedRef=useRef(initialIndex);
  const lastUserAt=useRef(Number.NEGATIVE_INFINITY);
  const emitTimer=useRef(0);
  const pendingEmit=useRef<string|undefined>(undefined);
  const navTimer=useRef(0);
  const frame=useRef(0);
  const touching=useRef(false);
  const settleTimer=useRef(0);
  const current=Math.min(Math.max(0,active),slides.length-1);

  const flushEmit=useCallback(()=>{
    window.clearTimeout(emitTimer.current);
    const id=pendingEmit.current;
    pendingEmit.current=undefined;
    if(id!==undefined)onChangeRef.current?.(id);
  },[]);
  const emit=useCallback((id:string,immediate=false)=>{
    lastUserAt.current=performance.now();
    pendingEmit.current=id;
    window.clearTimeout(emitTimer.current);
    if(immediate){flushEmit();return;}
    emitTimer.current=window.setTimeout(flushEmit,saveDelayMs);
  },[flushEmit]);
  useEffect(()=>{
    const onHidden=()=>{if(document.visibilityState==='hidden')flushEmit();};
    document.addEventListener('visibilitychange',onHidden);
    window.addEventListener('pagehide',flushEmit);
    return()=>{
      document.removeEventListener('visibilitychange',onHidden);
      window.removeEventListener('pagehide',flushEmit);
      flushEmit();
    };
  },[flushEmit]);

  const clearNavigating=useCallback(()=>{
    window.clearTimeout(navTimer.current);
    window.cancelAnimationFrame(frame.current);
    programmaticUntil.current=0;
    const track=trackRef.current;
    if(track)delete track.dataset.navigating;
  },[]);

  const pinTrack=useCallback((index:number,holdMs=80)=>{
    const track=trackRef.current;
    if(!track||index<0||index>=slides.length)return;
    const width=track.clientWidth;
    if(!width)return;
    window.cancelAnimationFrame(frame.current);
    window.clearTimeout(navTimer.current);
    track.dataset.navigating='true';
    programmaticUntil.current=performance.now()+holdMs;
    track.scrollTo({left:index*width,behavior:'instant'});
    // Clear the guard once synthetic scroll events settle without re-snapping over a newer user scroll.
    navTimer.current=window.setTimeout(()=>clearNavigating(),holdMs);
  },[slides.length,clearNavigating]);

  const navigateTo=useCallback((index:number,smooth:boolean)=>{
    const track=trackRef.current;
    if(!track||index<0||index>=slides.length)return;
    const width=track.clientWidth;
    if(!width)return;
    if(!smooth){pinTrack(index,80);return;}
    window.cancelAnimationFrame(frame.current);
    window.clearTimeout(navTimer.current);
    track.dataset.navigating='true';
    // A short eased tween: the browser's own smooth scroll is slow and its length is not ours to set.
    const from=track.scrollLeft;
    const target=index*width;
    const duration=Math.min(260,140+Math.abs(target-from)/width*60);
    const start=performance.now();
    programmaticUntil.current=start+duration+100;
    const stepFrame=(now:number)=>{
      const currentTrack=trackRef.current;
      if(!currentTrack)return;
      const liveTarget=index*currentTrack.clientWidth;
      const t=Math.min(1,(now-start)/duration);
      currentTrack.scrollLeft=from+(liveTarget-from)*(1-Math.pow(1-t,3));
      if(t<1)frame.current=window.requestAnimationFrame(stepFrame);
    };
    frame.current=window.requestAnimationFrame(stepFrame);
    // Frames can be starved (a throttled or backgrounded page); compute against live width so resizes stay aligned.
    navTimer.current=window.setTimeout(()=>{
      const currentTrack=trackRef.current;
      if(currentTrack&&currentTrack.clientWidth>0){
        currentTrack.scrollTo({left:index*currentTrack.clientWidth,behavior:'instant'});
      }
      clearNavigating();
    },duration+100);
  },[slides.length,pinTrack,clearNavigating]);

  useEffect(()=>{
    if(!activeId)return;
    const target=slides.findIndex(s=>s.id===activeId);
    if(target<0||target===reportedRef.current)return;
    if(performance.now()-lastUserAt.current<echoWindowMs)return;
    reportedRef.current=target;
    setActive(target);
    navigateTo(target,!reduced);
  },[activeId,slides,reduced,navigateTo]);

  const guardWidth=useCallback((track:HTMLElement)=>{
    const width=track.clientWidth;
    if(width===lastWidthRef.current)return false;
    // A window that shrinks to nothing and comes back at its old size has lost its scroll position
    // on the way, so zero counts as a width: the view is put back, never read as a swipe.
    lastWidthRef.current=width;
    if(!width)return false;
    resizingUntil.current=performance.now()+120;
    pinTrack(activeRef.current,120);
    return true;
  },[pinTrack]);

  // While a finger drags, the title, dots and height follow the page most in view.
  const follow=useCallback(()=>{
    const track=trackRef.current;
    if(!track||!track.clientWidth||guardWidth(track)||programmaticUntil.current>performance.now()||resizingUntil.current>performance.now())return;
    const next=Math.round(track.scrollLeft/track.clientWidth);
    if(next>=0&&next<slides.length&&next!==activeRef.current)setActive(next);
  },[slides.length,guardWidth]);

  const settle=useCallback(()=>{
    const track=trackRef.current;
    if(!track||!track.clientWidth||touching.current||guardWidth(track))return;
    // While the width or a programmatic pin is settling, re-check once it finishes instead of saving a stray offset.
    const tolerance=Math.max(4,Math.round(track.clientWidth*0.02));
    const wait=Math.max(resizingUntil.current,programmaticUntil.current)-performance.now();
    if(wait>0){
      const targetLeft=activeRef.current*track.clientWidth;
      if(resizingUntil.current<=performance.now()&&Math.abs(track.scrollLeft-targetLeft)<=tolerance){
        clearNavigating();
      }else{
        window.clearTimeout(settleTimer.current);
        settleTimer.current=window.setTimeout(()=>settleRef.current(),wait+20);
        return;
      }
    }else if(programmaticUntil.current>0){
      clearNavigating();
    }
    delete track.dataset.navigating;
    const next=Math.round(track.scrollLeft/track.clientWidth);
    if(next<0||next>=slides.length)return;
    if(Math.abs(track.scrollLeft-next*track.clientWidth)>tolerance){
      // Finish CSS scroll-snap cleanly when the browser stopped between two slides after release.
      navigateTo(next,!reduced);
    }
    setActive(next);
    if(next!==reportedRef.current){
      reportedRef.current=next;
      emit(slides[next].id);
    }
  },[slides,clearNavigating,emit,navigateTo,reduced]);
  const settleRef=useRef(settle);
  settleRef.current=settle;
  useEffect(()=>{
    const track=trackRef.current;
    if(!track)return;
    let raf=0;
    const onScroll=()=>{
      window.clearTimeout(settleTimer.current);
      settleTimer.current=window.setTimeout(settle,80);
      if(!raf)raf=window.requestAnimationFrame(()=>{raf=0;follow();});
    };
    track.addEventListener('scroll',onScroll,{passive:true});
    track.addEventListener('scrollend',settle,{passive:true});
    return()=>{
      window.clearTimeout(settleTimer.current);
      window.cancelAnimationFrame(raf);
      track.removeEventListener('scroll',onScroll);
      track.removeEventListener('scrollend',settle);
    };
  },[settle,follow]);

  // Only re-pin on mount or when slide count changes, not when `slides` gets a new array identity.
  useLayoutEffect(()=>{
    const track=trackRef.current;
    if(!track||typeof ResizeObserver==='undefined')return;
    lastWidthRef.current=track.clientWidth;
    if(lastWidthRef.current>0&&activeRef.current>0){
      pinTrack(activeRef.current,120);
    }
    const observer=new ResizeObserver(()=>{guardWidth(track);});
    observer.observe(track);
    return()=>observer.disconnect();
  },[pinTrack,guardWidth]);

  // The card follows the height of the slide in view, so a short view leaves no gap below it.
  useEffect(()=>{
    const slide=slideRefs.current[current];
    if(!slide||typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(()=>setHeight(slide.offsetHeight));
    observer.observe(slide);
    setHeight(slide.offsetHeight);
    return()=>observer.disconnect();
  },[current,slides.length]);

  /** Moves by one view in either direction, wrapping round at both ends. */
  const step=(direction:1|-1)=>{
    const count=slides.length;
    if(count<2)return;
    const index=(current+direction+count)%count;
    navigateTo(index,!reduced);
    setActive(index);
    if(index!==reportedRef.current){
      reportedRef.current=index;
      emit(slides[index].id,true);
    }
  };

  // Only a deliberate horizontal swipe cancels a running arrow tween; a plain tap inside the card must
  // not drop the track mid-way and snap back to the previous view.
  const takeOver=()=>{if(programmaticUntil.current>0)clearNavigating();};

  // The track cannot scroll past its ends, so a swipe that pushes beyond one is read here and wraps.
  const edgeSwipe=useRef<{x:number;y:number;index:number;scrollLeft:number}|null>(null);
  const swipeStart=useRef<{x:number;y:number}|null>(null);
  const startTouch=(event:React.TouchEvent<HTMLDivElement>)=>{
    touching.current=true;
    window.clearTimeout(settleTimer.current);
    const track=trackRef.current;
    const touch=event.touches[0];
    swipeStart.current=touch&&event.touches.length===1?{x:touch.clientX,y:touch.clientY}:null;
    const atEnd=slides.length>1&&(current===0||current===slides.length-1);
    edgeSwipe.current=track&&touch&&event.touches.length===1&&atEnd&&!ownsSidewaysTouch(event.target,track)
      ?{x:touch.clientX,y:touch.clientY,index:current,scrollLeft:track.scrollLeft}:null;
  };
  const moveTouch=(event:React.TouchEvent<HTMLDivElement>)=>{
    const start=swipeStart.current;
    const touch=event.touches[0];
    if(!start||!touch)return;
    const dx=Math.abs(touch.clientX-start.x);
    const dy=Math.abs(touch.clientY-start.y);
    if(dx>8&&dx>dy*1.2)takeOver();
  };
  const endTouch=(event:React.TouchEvent<HTMLDivElement>)=>{
    touching.current=false;
    swipeStart.current=null;
    const start=edgeSwipe.current;
    edgeSwipe.current=null;
    const track=trackRef.current;
    const touch=event.changedTouches[0];
    if(start&&touch&&track){
      const wrap=edgeWrapDirection({
        dx:touch.clientX-start.x,
        dy:touch.clientY-start.y,
        startIndex:start.index,
        startScrollLeft:start.scrollLeft,
        scrollLeft:track.scrollLeft,
        maxScroll:Math.max(0,track.scrollWidth-track.clientWidth),
        count:slides.length,
      });
      if(wrap!==0){step(wrap);return;}
    }
    window.clearTimeout(settleTimer.current);
    settleTimer.current=window.setTimeout(()=>settleRef.current(),80);
  };
  const previous=slides[(current-1+slides.length)%slides.length];
  const next=slides[(current+1)%slides.length];

  return <div className={`swipe-carousel ${className}`.trim()} role="group" aria-roledescription="carousel" aria-label={label}>
    <div className="swipe-carousel-bar">
      <p className="swipe-carousel-title" aria-live="polite">{slides[current].ariaLabel}</p>
      {toolbar&&<div className="swipe-carousel-toolbar">{toolbar}</div>}
    </div>
    <div ref={trackRef} className="swipe-carousel-track" style={height?{height}:undefined} data-reduced={reduced||undefined}
      onWheel={takeOver} onTouchStart={startTouch} onTouchMove={moveTouch} onTouchEnd={endTouch} onTouchCancel={()=>{touching.current=false;swipeStart.current=null;edgeSwipe.current=null;window.clearTimeout(settleTimer.current);settleTimer.current=window.setTimeout(()=>settleRef.current(),80);}}>
      {slides.map((slide,index)=><div key={slide.id} ref={element=>{slideRefs.current[index]=element;}}
        className="swipe-carousel-slide" role="group" aria-roledescription="slide" aria-label={`${slide.ariaLabel}, ${index+1} of ${slides.length}`}
        id={`${baseId}-${slide.id}`} inert={index!==current} aria-hidden={index!==current||undefined}>
        {slide.content}
      </div>)}
    </div>
    {slides.length>1&&<div className="swipe-carousel-footer">
      <Button variant="tertiary" size="icon" className="swipe-carousel-arrow" aria-label={`Previous view: ${previous.ariaLabel}`} onClick={()=>step(-1)}><ChevronLeft size={18} aria-hidden="true"/></Button>
      <div className="swipe-carousel-dots" aria-hidden="true">{slides.map((slide,index)=><span key={slide.id} className="swipe-carousel-dot" data-active={index===current||undefined}/>)}</div>
      <Button variant="tertiary" size="icon" className="swipe-carousel-arrow" aria-label={`Next view: ${next.ariaLabel}`} onClick={()=>step(1)}><ChevronRight size={18} aria-hidden="true"/></Button>
    </div>}
  </div>;
}
