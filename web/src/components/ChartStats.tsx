import type {ReactNode} from 'react';

export type ChartStat={
  label:string;
  /** The formatted figure, or "—" while it is unknown. */
  value:string;
  unit?:string;
  /** Said under the label only when it adds something, such as a coverage gap. */
  note?:ReactNode;
  tone?:string;
};

/** Longer than this with its unit, three figures no longer share a phone's line: "172.8 lb" does, "2,063 kcal" does not. */
const INLINE_CHARS=8;

/**
 * The figures that sum a chart's period up. The first is the one the card is about and the only big number on it;
 * the rest stand beside it at reading size.
 */
export function ChartStats({items}:{items:readonly ChartStat[]}){
  const long=items.some(({value,unit=''})=>value.length+unit.length>INLINE_CHARS)||undefined;
  return <dl className="energy-stats" data-long={long}>{items.map(({label,value,unit,note,tone})=><div key={label} className={tone}>
    <dt>{label}</dt>
    <dd>{value}{unit&&value!=='—'&&<> <span className="unit">{unit}</span></>}</dd>
    {note&&<small>{note}</small>}
  </div>)}</dl>;
}
