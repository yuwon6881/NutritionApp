import {useRef,useState,type CSSProperties,type KeyboardEvent} from 'react';
import {MoveHorizontal} from 'lucide-react';
import {usePointerGesture} from './ui/usePointerGesture';

/** How far one press of a key moves the divider, in per cent of the photo. */
const steps:Record<string,number>={ArrowRight:2,ArrowUp:2,ArrowLeft:-2,ArrowDown:-2,PageUp:10,PageDown:-10};

/**
 * Before/after comparison in one frame: the past photo shows left of the divider and the present one right of it.
 * On a phone this keeps both photos at full width instead of two thumbnails stacked far apart. The divider is the
 * slider itself, for the pointer anywhere on the photo and for the arrow keys.
 */
export function CompareOverlay({pastSrc,presentSrc,pastLabel,presentLabel}:{pastSrc:string;presentSrc:string;pastLabel:string;presentLabel:string}){
  const [split,setSplit]=useState(50);
  const frame=useRef<HTMLDivElement>(null);
  const place=(value:number)=>setSplit(Math.min(100,Math.max(0,Math.round(value))));
  const gesture=usePointerGesture(frame,x=>{
    const box=gesture.geometry.read();
    if(box&&box.width>0)place((x-box.left)/box.width*100);
  });
  const onKeyDown=(event:KeyboardEvent)=>{
    const next=event.key==='Home'?0:event.key==='End'?100:event.key in steps?split+steps[event.key]:null;
    if(next===null)return;
    event.preventDefault();
    place(next);
  };
  return <div className="compare-overlay">
    <div ref={frame} className="compare-overlay-frame" {...gesture.bind} style={{'--split':`${split}%`,'--at':split} as CSSProperties}>
      <img src={pastSrc} alt={pastLabel} decoding="async"/>
      <img className="compare-overlay-present" src={presentSrc} alt={presentLabel} decoding="async"/>
      <span className="compare-overlay-divider" role="slider" tabIndex={0} aria-label="Photo divider" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={split} aria-valuetext={`${split}% past, ${100-split}% present`} onKeyDown={onKeyDown}>
        <span className="compare-overlay-grip" aria-hidden="true"><MoveHorizontal size={20}/></span>
      </span>
      <span className="tag past-tag compare-overlay-tag-past" aria-hidden="true">Past</span>
      <span className="tag present-tag compare-overlay-tag-present" aria-hidden="true">Present</span>
    </div>
  </div>;
}
