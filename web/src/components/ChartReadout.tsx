import type {ReactNode} from 'react';
import {readoutDate} from '../lib/format';

/** The selected day over a chart that plots one figure: the day and its status, then the figure on the trailing edge. */
export function SingleReadout({id,date,detail,label,absent=false,children}:{
  id:string;
  date:string;
  /** What is known about the day; the line keeps its height when there is nothing to say. */
  detail?:ReactNode;
  /** Names the figure for assistive technology; the view's own title already shows it. */
  label:string;
  absent?:boolean;
  children:ReactNode;
}){
  return <div id={id} className="chart-readout chart-readout-single" aria-live="polite">
    <div className="chart-readout-when">
      <strong className="chart-readout-date"><time dateTime={date}>{readoutDate(date)}</time></strong>
      {detail!==undefined&&<span className="chart-readout-detail">{detail}</span>}
    </div>
    <dl><dt className="sr-only">{label}</dt><dd className={absent?'is-absent':undefined}>{children}</dd></dl>
  </div>;
}
