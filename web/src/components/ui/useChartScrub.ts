import {useEffect,useRef,useState} from 'react';
import {nearestIndex,steppedIndex} from '../../lib/chartScrub';
import {useFrameTask} from './useFrameTask';
import {useGestureRect} from './useGestureRect';

/** A finger that has moved this far, and more sideways than up or down, is reading along the chart. */
const FOLLOW_PX=6;

/**
 * Touch-first chart inspection. A finger sliding sideways (or a mouse moving)
 * over the chart selects the nearest point, a tap selects one, and arrow keys
 * step through points when the chart group has focus. The selection starts at
 * the latest point, so the readout always states a real value instead of
 * relying on hover tooltips, which never appear on touch screens. Scrolling
 * the page with a finger on the chart stays available and leaves the selection
 * as it was, because the chart only claims sideways movement (`touch-action: pan-y`).
 *
 * A chart wider than its frame passes `tapToSelect`: the finger then scrolls
 * the bars, and only a tap (a touch the browser did not take over for
 * scrolling) selects one. The mouse still follows the pointer.
 */
export function useChartScrub(positions:readonly number[],{tapToSelect=false,selectedIndex,onSelectIndex}:{tapToSelect?:boolean;selectedIndex?:number;onSelectIndex?:(index:number)=>void}={}){
  const count=positions.length;
  const [internalIndex,setInternalIndex]=useState(Math.max(0,count-1));
  const index=selectedIndex!==undefined?Math.min(selectedIndex,Math.max(0,count-1)):internalIndex;
  const target=useRef<SVGSVGElement|null>(null);
  const geometry=useGestureRect(target);
  const touch=useRef<{id:number;x:number;y:number;following:boolean}|null>(null);
  const setIndex=(next:number)=>{setInternalIndex(next);onSelectIndex?.(next);};
  const selection=useFrameTask((x:number)=>{const next=nearestIndex(positions,x);if(next>=0)setIndex(next);});
  // A new series (period change, view change) starts again from its latest point unless controlled.
  useEffect(()=>{if(selectedIndex===undefined)setIndex(Math.max(0,count-1));},[count]);

  const pick=(event:React.PointerEvent<SVGSVGElement>)=>{
    const svg=event.currentTarget;
    if(target.current!==svg)geometry.invalidate();
    target.current=svg;
    const rect=geometry.read();
    if(!rect)return;
    const viewBoxWidth=svg.viewBox.baseVal?.width||rect.width;
    const x=(event.clientX-rect.left)*(viewBoxWidth/Math.max(1,rect.width));
    selection.schedule(x);
  };

  return {
    index:Math.min(index,Math.max(0,count-1)),
    svgProps:{
      onPointerDown:(event:React.PointerEvent<SVGSVGElement>)=>{
        geometry.invalidate();
        if(event.pointerType==='mouse'){pick(event);selection.flush();return;}
        if(event.isPrimary)touch.current={id:event.pointerId,x:event.clientX,y:event.clientY,following:false};
      },
      onPointerMove:(event:React.PointerEvent<SVGSVGElement>)=>{
        if(event.pointerType==='mouse'){pick(event);return;}
        const finger=touch.current;
        if(tapToSelect||finger?.id!==event.pointerId)return;
        if(!finger.following){
          const across=Math.abs(event.clientX-finger.x);
          if(across<FOLLOW_PX||across<=Math.abs(event.clientY-finger.y))return;
          finger.following=true;
        }
        pick(event);
      },
      onPointerUp:(event:React.PointerEvent<SVGSVGElement>)=>{
        if(event.pointerType!=='mouse'&&touch.current?.id!==event.pointerId)return;
        touch.current=null;
        pick(event);selection.flush();
      },
      onPointerCancel:()=>{touch.current=null;selection.cancel();geometry.invalidate();},
      onPointerLeave:()=>selection.flush(),
    },
    groupProps:{
      tabIndex:0,
      onKeyDown:(event:React.KeyboardEvent<HTMLElement>)=>{
        const next=steppedIndex(index,event.key,count);
        if(next===null)return;
        event.preventDefault();
        selection.cancel();
        setIndex(next);
      },
    },
  };
}
