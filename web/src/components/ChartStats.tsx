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

/** Longer than this with its unit, a figure needs the narrow card's stacked units: "172.8 lb" fits beside its unit, "2,063 kcal" does not. */
const INLINE_CHARS=8;

/**
 * The two or three figures that sum a chart's period up, side by side between hairlines above it.
 * A number never breaks: narrow cards stack the unit under every figure alike.
 */
export function ChartStats({items}:{items:readonly ChartStat[]}){
  const stacked=items.some(({value,unit=''})=>value.length+unit.length>INLINE_CHARS)||undefined;
  return <dl className="energy-stats">{items.map(({label,value,unit,note,tone})=><div key={label} className={tone} data-stacked={stacked}>
    <dt>{label}</dt>
    <dd><span className="energy-stat-value">{value}</span>{unit&&value!=='—'&&<> <span className="unit">{unit}</span></>}</dd>
    {note&&<small>{note}</small>}
  </div>)}</dl>;
}
