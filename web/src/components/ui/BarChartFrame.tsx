import type {ReactNode} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {Button} from './Button';
import type {BarViewport} from './useBarViewport';

/** Width of the fixed value axis beside a scrolling plot. */
export const BAR_AXIS_WIDTH=52;

/**
 * A value axis that stays put beside a horizontally scrolling plot. The plot is
 * `contentWidth` wide in its own coordinates, so bars keep a readable width on
 * every screen and the period is explored by scrolling instead of squeezing.
 */
export function BarChartFrame({viewport,height,axis,label,plotProps,children}:{
  viewport:BarViewport;
  height:number;
  axis:ReactNode;
  label:string;
  plotProps?:React.SVGProps<SVGSVGElement>;
  children:ReactNode;
}){
  const {edges,contentWidth,scrollable,scrollerProps}=viewport;
  return <div className="bar-chart-frame">
    <svg className="bar-chart-axis" width={BAR_AXIS_WIDTH} height={height} viewBox={`0 0 ${BAR_AXIS_WIDTH} ${height}`} aria-hidden="true">{axis}</svg>
    <div className={`bar-chart-scroller${scrollable?'':' is-whole'}${edges.back?' can-back':''}${edges.forward?' can-forward':''}`} {...scrollerProps}>
      {contentWidth>0&&<svg className="bar-chart-plot" width={contentWidth} height={height} viewBox={`0 0 ${contentWidth} ${height}`} role="img" aria-label={label} {...plotProps}>{children}</svg>}
    </div>
  </div>;
}

/**
 * The selected slot's column. It sits behind the gridlines and bars and runs down
 * through the slot's axis label, so the bar and its date read as one selected column.
 * Callers render it first; the readout above the chart carries the values, so the
 * chart has no hover tooltip of its own.
 */
export function SelectedSlot({index,slot,top,bottom}:{index:number;slot:number;top:number;bottom:number}){
  if(index<0)return null;
  const inset=Math.min(4,slot*.08);
  return <rect className="bar-slot-selected" x={index*slot+inset} y={top} width={Math.max(0,slot-inset*2)} height={Math.max(0,bottom-top)} rx={Math.min(10,slot/4)}/>;
}

/**
 * The row over a plot: the value axis's unit above its numbers, and the dates in view. A period
 * longer than the plot also gets earlier/later buttons either side of the dates on expanded
 * windows, for mouse users; compact and medium windows scroll by finger, and the scroller's faded
 * edge shows where more days wait.
 */
export function BarChartNav({range,unit,viewport,pager}:{
  range:string;
  /** The value axis's unit, such as "kg". */
  unit:string;
  viewport:BarViewport;
  /** Plural noun for the page buttons, such as "days". */
  pager:string;
}){
  const {edges,scrollable,scrollPage}=viewport;
  return <div className="bar-chart-nav">
    <span className="bar-chart-unit" aria-hidden="true">{unit}</span>
    <div className="bar-chart-dates">
      {scrollable&&<Button variant="tertiary" size="icon" className="bar-chart-page" aria-label={`Show earlier ${pager}`} disabled={!edges.back} onClick={()=>scrollPage(-1)}><ChevronLeft size={18} aria-hidden="true"/></Button>}
      <p className="bar-chart-range">{range}</p>
      {scrollable&&<Button variant="tertiary" size="icon" className="bar-chart-page" aria-label={`Show later ${pager}`} disabled={!edges.forward} onClick={()=>scrollPage(1)}><ChevronRight size={18} aria-hidden="true"/></Button>}
    </div>
  </div>;
}
