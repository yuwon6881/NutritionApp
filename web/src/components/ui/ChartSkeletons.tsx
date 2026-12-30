import type {CSSProperties} from 'react';
import {LineOutline,SkeletonBlock,SkeletonLine} from './Skeleton';

const indexes=(count:number)=>Array.from({length:count},(_,index)=>index);

/** The period figures over a chart (ChartStats): one that leads and the rest beside it. `long` as there. */
export function SkeletonStats({count=3,long=false}:{count?:number;long?:boolean}){
  return <dl className="energy-stats" data-long={long||undefined} aria-hidden="true">
    {indexes(count).map(index=><div key={index}><dt><SkeletonLine width={72}/></dt><dd><SkeletonLine width={index?56:96} height={index?13:22}/></dd></div>)}
  </dl>;
}

/** The selected day's readout: one figure on the trailing edge, or a row of `cells`. */
export function SkeletonReadout({cells=0,energy=false}:{cells?:number;energy?:boolean}){
  if(!cells)return <div className="chart-readout chart-readout-single" aria-hidden="true">
    <div className="chart-readout-when"><span className="chart-readout-date"><SkeletonLine width={92} height={13}/></span><span className="chart-readout-detail"><SkeletonLine width={76}/></span></div>
    <dl><dd><SkeletonLine width={64} height={15}/></dd></dl>
  </div>;
  return <div className="chart-readout energy-readout" aria-hidden="true">
    <div className="energy-readout-head"><span className="chart-readout-date"><SkeletonLine width={92} height={13}/></span></div>
    <dl className={energy?'energy-readout-cells is-energy':'energy-readout-cells'}>
      {indexes(cells).map(index=><div key={index}><dt><SkeletonLine width={64}/></dt><dd><SkeletonLine width={52} height={14}/></dd></div>)}
    </dl>
  </div>;
}

const BAR_HEIGHTS=[46,62,38,70,54,80,48,66,42,74,58,50];
const AXIS_LABELS=4;

/** A plot beside its value axis, at the height the real one takes: bars, or a trend line. */
export function SkeletonChart({height=220,kind='bars'}:{height?:number;kind?:'bars'|'line'}){
  return <div className="skeleton-plot" aria-hidden="true">
    <div className="skeleton-plot-nav"><SkeletonBlock width={148} height={13}/></div>
    <div className="skeleton-plot-axis" style={{height:height-30}}>{indexes(AXIS_LABELS).map(index=><SkeletonBlock key={index} width={26} height={9}/>)}</div>
    <div className={`skeleton-chart is-${kind}`} style={{height:height-30}}>
      {kind==='bars'
        ?BAR_HEIGHTS.map((bar,index)=><span key={index} className="skeleton-block" style={{height:`${bar}%`}}/>)
        :<LineOutline/>}
    </div>
  </div>;
}

/** The key under a chart; a spare one stands only where the readout has no room for the marks. */
export const SkeletonLegend=({spare=false}:{spare?:boolean})=><p className={`chart-legend${spare?' is-spare':''}`} aria-hidden="true"><span><SkeletonLine width={92}/></span><span><SkeletonLine width={92}/></span></p>;

/**
 * A Dashboard chart card whose code is still loading. Its title is already known, so it stands in
 * place at once; the figures, readout and plot take the shapes the first view will have.
 */
export function ChartCardSkeleton({title,figures=3,long=false,cells=0,kind='bars',height=214,views=true}:{title:string;figures?:number;long?:boolean;cells?:number;kind?:'bars'|'line';height?:number;views?:boolean}){
  return <section className="panel dashboard-wide-card" aria-busy="true" aria-label={title}>
    <div className="dashboard-card-head"><h3 className="dashboard-card-title">{title}</h3>{views&&<SkeletonBlock width={118} height={36} radius={10}/>}</div>
    {views&&<div className="chart-card-skeleton-bar" aria-hidden="true"><SkeletonBlock width={186} height={30} radius={15}/></div>}
    <SkeletonStats count={figures} long={long}/>
    <SkeletonReadout cells={cells} energy={cells>0}/>
    <SkeletonChart height={height} kind={kind}/>
    {cells>0&&<SkeletonLegend spare/>}
  </section>;
}

const ROW_WIDTHS=['64%','42%','56%','36%'];

/** A card that is a title and a few lines of what it holds, at the height it will have (one per width tier where that differs). */
export function BlockCardSkeleton({title,className='',height}:{title:string;className?:string;height:number|readonly [compact:number,medium:number,expanded:number]}){
  const [compact,medium,expanded]=typeof height==='number'?[height,height,height]:height;
  const size={'--rows-compact':`${compact}px`,'--rows-medium':`${medium}px`,'--rows-expanded':`${expanded}px`} as CSSProperties;
  return <section className={`panel dashboard-wide-card ${className}`.trim()} aria-busy="true" aria-label={title}>
    <h3 className="dashboard-card-title">{title}</h3>
    <div className="skeleton-rows block-rows" style={size} aria-hidden="true">{indexes(Math.max(1,Math.round(compact/44))).map(index=><SkeletonBlock key={index} width={ROW_WIDTHS[index%4]}/>)}</div>
  </section>;
}

/** One weigh-in while it loads, in the row's own columns. */
export const WeighInRowOutline=()=><div className="weigh-in-row" aria-hidden="true">
  <p className="weigh-in-date"><strong><SkeletonLine width={48}/></strong><span><SkeletonLine width={28} height={9}/></span></p>
  <p className="weigh-in-kg"><SkeletonLine width={62} height={16}/></p><span className="weigh-in-spot"/><p className="weigh-in-meta"><SkeletonLine width={52}/></p>
</div>;

/** The Latest weigh-ins card: its title and a week of dated rows, with the way to `more` for a longer period. */
export function WeighInListSkeleton({rows=7,more=false}:{rows?:number;more?:boolean}){
  return <section className="panel dashboard-wide-card" aria-busy="true" aria-label="Latest weigh-ins">
    <div className="weight-history-panel">
      <div className="section-heading"><div><h2>Latest weigh-ins</h2></div></div>
      <div className="weigh-in-outline" aria-hidden="true">{indexes(rows).map(index=><WeighInRowOutline key={index}/>)}</div>
      {more&&<div className="weigh-in-more" aria-hidden="true"><SkeletonBlock width={92} height={12}/><SkeletonBlock width={112} height={44} radius={12}/></div>}
    </div>
  </section>;
}
