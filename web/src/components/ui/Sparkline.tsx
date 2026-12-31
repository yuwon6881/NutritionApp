import type {CSSProperties} from 'react';
import './sparkline.css';

/** A line without axes or words, ending in a dot at the latest value. The text beside it says the numbers. */
export function Sparkline({points}:{points:readonly {x:number;y:number}[]}){
  if(points.length<2)return null;
  return <span className="sparkline" aria-hidden="true">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={points.map(point=>`${point.x},${point.y}`).join(' ')} vectorEffect="non-scaling-stroke"/></svg>
    <i style={{'--y':points.at(-1)!.y} as CSSProperties}/>
  </span>;
}
