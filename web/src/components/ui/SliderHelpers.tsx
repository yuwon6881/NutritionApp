import type {ReactNode} from 'react';
import {Minus,Plus} from 'lucide-react';
import {nudgeValue} from '../../lib/sliderSnap';
import './slider-helpers.css';

/** − and + either side of a slider's value: small round changes without dragging. */
export function SliderNudge({label,step,value,min,max,disabled,onChange,children}:{
  label:string;
  step:number;
  value:number;
  min:number;
  max:number;
  disabled?:boolean;
  onChange:(value:number)=>void;
  children:ReactNode;
}){
  const move=(direction:1|-1)=>onChange(nudgeValue(value,direction,step,min,max));
  return <div className="slider-nudge" role="group" aria-label={`Fine-tune ${label.toLowerCase()}`}>
    <button type="button" className="slider-stepper-btn" aria-label={`Decrease by ${step}`} disabled={disabled||value<=min} onClick={()=>move(-1)}><Minus size={15} aria-hidden="true"/></button>
    {children}
    <button type="button" className="slider-stepper-btn" aria-label={`Increase by ${step}`} disabled={disabled||value>=max} onClick={()=>move(1)}><Plus size={15} aria-hidden="true"/></button>
  </div>;
}

/** The two ends of the recommended range, each standing under its place on the track and pressable. */
export function RecommendedEnds({ends,current,disabled,format,onChange}:{
  ends:{value:number;at:number}[];
  current:number;
  disabled?:boolean;
  format:(value:number)=>string;
  onChange:(value:number)=>void;
}){
  const [first,last]=ends;
  return <div className="slider-ends" role="group" aria-label="Recommended range">
    <span className="slider-ends-line" style={{left:`${first.at}%`,width:`${last.at-first.at}%`}} aria-hidden="true"/>
    {ends.map(end=><button
      key={end.value}
      type="button"
      className="slider-end"
      style={{left:`${end.at}%`}}
      aria-label={`Set to ${format(end.value)}`}
      aria-pressed={current===end.value}
      disabled={disabled}
      onClick={()=>onChange(end.value)}
    ><span>{format(end.value)}</span></button>)}
    <span className="slider-ends-caption" style={{left:`${(first.at+last.at)/2}%`}} aria-hidden="true">Recommended</span>
  </div>;
}
