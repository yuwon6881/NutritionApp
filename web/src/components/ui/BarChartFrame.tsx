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
 * With `pager`, expanded windows also get earlier/later buttons over the plot's
 * edges for mouse users; compact and medium windows scroll by finger.
 */
export function BarChartFrame({viewport,height,axis,label,plotProps,pager,children}:{
  viewport:BarViewport;
  height:number;
  axis:ReactNode;
  label:string;
  plotProps?:React.SVGProps<SVGSVGElement>;
  /** Plural noun for the page buttons, such as "days". */
  pager?:string;
  children:ReactNode;
}){
  const {edges,contentWidth,scrollable,scrollPage,scrollerProps}=viewport;
  const top=Math.round(height/2-20);
  return <div className="bar-chart-frame">
    <svg className="bar-chart-axis" width={BAR_AXIS_WIDTH} height={height} viewBox={`0 0 ${BAR_AXIS_WIDTH} ${height}`} aria-hidden="true">{axis}</svg>
    <div className={`bar-chart-scroller${edges.back?' can-back':''}${edges.forward?' can-forward':''}`} {...scrollerProps}>
      {contentWidth>0&&<svg className="bar-chart-plot" width={contentWidth} height={height} viewBox={`0 0 ${contentWidth} ${height}`} role="img" aria-label={label} {...plotProps}>{children}</svg>}
    </div>
    {pager&&scrollable&&<>
      <Button variant="secondary" size="icon" className="bar-chart-edge bar-chart-edge-back" style={{top}} aria-label={`Show earlier ${pager}`} disabled={!edges.back} onClick={()=>scrollPage(-1)}><ChevronLeft size={18} aria-hidden="true"/></Button>
      <Button variant="secondary" size="icon" className="bar-chart-edge bar-chart-edge-forward" style={{top}} aria-label={`Show later ${pager}`} disabled={!edges.forward} onClick={()=>scrollPage(1)}><ChevronRight size={18} aria-hidden="true"/></Button>
    </>}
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

/** The dates currently in view. The scroller's faded edge shows where more days wait. */
export function BarChartNav({range}:{range:string}){
  return <div className="bar-chart-nav">
    <p className="bar-chart-range">{range}</p>
  </div>;
}
