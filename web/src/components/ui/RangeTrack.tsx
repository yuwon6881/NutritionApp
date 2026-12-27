import type {CSSProperties} from 'react';
import './range-track.css';

/**
 * A value against the range it should stay in: the range is the middle half of the track with both edges named,
 * and the marker shows where the value is. Decorative: whatever holds it says the same in words.
 */
export function RangeTrack({position,out=false,low,high}:{position:number|null;out?:boolean;low:string;high:string}){
  return <span className={`range-track${out?' is-out':''}`} aria-hidden="true">
    <span className="range-track-line"><i/>{position!=null&&<b style={{'--at':position} as CSSProperties}/>}</span>
    <span className="range-track-ends"><small>{low}</small><small>{high}</small></span>
  </span>;
}
