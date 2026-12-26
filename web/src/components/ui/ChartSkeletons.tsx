import {SkeletonBlock} from './Skeleton';

const indexes=(count:number)=>Array.from({length:count},(_,index)=>index);

/** The period figures over a chart (ChartStats): each value over its name, between hairlines. */
export function SkeletonStats({count=3}:{count?:number}){
  return <div className="energy-stats skeleton-stats" aria-hidden="true">
    {indexes(count).map(index=><div key={index}><SkeletonBlock width="min(72px,80%)" height={22}/><SkeletonBlock width="min(88px,95%)" height={11}/></div>)}
  </div>;
}

/** The selected day's readout: one figure on the trailing edge, or a row of `cells`. */
export function SkeletonReadout({cells=0}:{cells?:number}){
  if(!cells)return <div className="chart-readout chart-readout-single" aria-hidden="true">
    <div className="chart-readout-when"><SkeletonBlock width={92} height={16}/><SkeletonBlock width={76} height={11}/></div>
    <SkeletonBlock width={76} height={20}/>
  </div>;
  return <div className="chart-readout energy-readout skeleton-readout" aria-hidden="true">
    <div className="energy-readout-head"><SkeletonBlock width={92} height={16}/></div>
    <div className="energy-readout-cells is-energy">
      {indexes(cells).map(index=><div key={index}><SkeletonBlock width="min(72px,90%)" height={11}/><SkeletonBlock width="min(60px,75%)" height={20}/></div>)}
    </div>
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
        :<svg viewBox="0 0 100 40" preserveAspectRatio="none"><path d="M0 12C12 8 20 16 32 15S52 24 64 22 84 32 100 28"/></svg>}
    </div>
  </div>;
}

/**
 * A Dashboard chart card whose code is still loading. Its title is already known, so it stands in
 * place at once; the figures, readout and plot take the shapes the first view will have.
 */
export function ChartCardSkeleton({title,figures=3,cells=0,kind='bars',height=214,period=true}:{title:string;figures?:number;cells?:number;kind?:'bars'|'line';height?:number;period?:boolean}){
  return <section className="panel dashboard-wide-card chart-card-skeleton" aria-busy="true" aria-label={title}>
    <div className="dashboard-card-head"><h3 className="dashboard-card-title">{title}</h3>{period&&<SkeletonBlock width={118} height={36} radius={10}/>}</div>
    <div className="chart-card-skeleton-bar" aria-hidden="true"><SkeletonBlock width={186} height={30} radius={15}/></div>
    <SkeletonStats count={figures}/>
    <SkeletonReadout cells={cells}/>
    <SkeletonChart height={height} kind={kind}/>
    {kind==='bars'&&<div className="skeleton-legend" aria-hidden="true"><SkeletonBlock width={92} height={11}/><SkeletonBlock width={92} height={11}/></div>}
  </section>;
}

/** The Latest weigh-ins card: its title and a few dated rows. */
export function WeighInListSkeleton({rows=7}:{rows?:number}){
  return <section className="panel dashboard-wide-card" aria-busy="true" aria-label="Latest weigh-ins">
    <div className="weight-history-panel">
      <div className="section-heading"><div><h2>Latest weigh-ins</h2></div></div>
      <div className="weigh-in-outline" aria-hidden="true">{indexes(rows).map(index=><div key={index} className="weigh-in-row">
        <SkeletonBlock width={76} height={15}/>
        <SkeletonBlock width={62} height={20}/><SkeletonBlock width={52} height={13}/>
        <SkeletonBlock width={28} height={8} radius={999}/>
      </div>)}</div>
      <div className="weigh-in-more" aria-hidden="true"><SkeletonBlock width={92} height={12}/><SkeletonBlock width={112} height={44} radius={12}/></div>
    </div>
  </section>;
}
