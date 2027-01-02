import {useId,useState} from 'react';
import {EmptyState} from './ui/EmptyState';
import type {NutritionStore} from '../useNutritionStore';
import type {ProgressSummary} from '../types';
import {energyLabel,unitsFor} from '../lib/units';
import {energyDisplay} from '../lib/energyDisplay';
import {dateSpan} from '../lib/chartLabels';
import {SegmentedControl} from './ui/SegmentedControl';
import {useChartScrub} from './ui/useChartScrub';
import {useBarViewport,useRevealBar,type BarViewport} from './ui/useBarViewport';
import {BarChartNav} from './ui/BarChartFrame';
import {BalanceChart,IntakeChart} from './EnergyBalanceCharts';
import {EnergyReadout,type EnergyView} from './EnergyReadout';
import {EnergyStats} from './EnergyStats';
import {SkeletonBlock,SkeletonRegion} from './ui/Skeleton';
import {SkeletonChart,SkeletonLegend,SkeletonReadout,SkeletonStats} from './ui/ChartSkeletons';

const groupingSingular={daily:'day',weekly:'week',monthly:'month'} as const;
const groupingPlural={daily:'days',weekly:'weeks',monthly:'months'} as const;

/** With `view` the caller chooses the chart and the card's own title and chart switch are left out. */
export function EnergyBalance({store,summary,error,view:fixedView,viewport:externalViewport,selectedIndex,onSelectIndex,mode:controlledMode,onMode}:{store:NutritionStore;summary?:ProgressSummary;error?:string;view?:EnergyView;viewport?:BarViewport;selectedIndex?:number;onSelectIndex?:(index:number)=>void;mode?:'average'|'total';onMode?:(mode:'average'|'total')=>void}){
  const state=store.state!;
  const units=unitsFor(state.settings);
  const [internalMode,setInternalMode]=useState<'average'|'total'>('average');
  const mode=controlledMode??internalMode;
  const setMode=onMode??setInternalMode;
  const grouped=summary!=null&&summary.grouping.energy!=='daily';
  const rows=(summary?.energy.series??[]).map(row=>energyDisplay(row,grouped&&mode==='average'));
  const grouping=summary?.grouping.energy??'daily';
  const stats=summary?.energy.statistics;
  const internalViewport=useBarViewport(rows.length);
  const viewport=externalViewport??internalViewport;
  const scrub=useChartScrub(rows.map((_,index)=>viewport.slot*(index+.5)),{tapToSelect:viewport.scrollable,selectedIndex,onSelectIndex});
  useRevealBar(viewport,scrub.index);
  const selected=rows[scrub.index];
  const readoutId=useId();
  const [chosenView,setView]=useState<EnergyView>('intake');
  const view=fixedView??chosenView;
  // A chart is drawn only once it has something to draw; a period of unknown days says why instead.
  const hasIntake=rows.some(row=>row.intake!=null);
  const hasMaintenance=rows.some(row=>row.maintenance!=null);
  const hasBalance=rows.some(row=>row.balance!=null);
  const drawable=view==='intake'?hasIntake||hasMaintenance:hasBalance;
  const visibleSpan=rows.length?dateSpan(rows[viewport.edges.first]?.date??rows[0].date,rows[viewport.edges.last]?.end??rows.at(-1)!.end):'';
  const chartProps={rows,grouping,energyUnit:units.energy,viewport,selected:scrub.index,plotProps:scrub.svgProps};
  return <section className="panel energy-history">
    {!fixedView&&<div className="section-heading"><div><h2>Energy balance</h2>{summary?<p>{dateSpan(summary.start,summary.end)}</p>:<SkeletonBlock width={150} height={12} className="skeleton-subtitle"/>}</div></div>}
    {!summary&&!error&&<SkeletonRegion label="Loading energy balance…">
      <SkeletonStats long/>
      <SkeletonReadout cells={3} energy/>
      <SkeletonChart height={206}/>
      <SkeletonLegend spare/>
    </SkeletonRegion>}
    {!summary&&error&&<EmptyState plot="bars" title="Not available right now" description="Your diary is safe. Retry the connection above."/>}
    {summary&&<>
      {hasIntake&&<EnergyStats stats={stats} energyUnit={units.energy}/>}
      {grouped&&drawable&&<SegmentedControl<'average'|'total'> quiet id={readoutId+'-mode'} label="Chart values" value={mode} onChange={setMode} options={[{value:'average',label:'Daily averages'},{value:'total',label:'Totals'}]}/>}
      {drawable?<div className="chart-scrub energy-charts" role="group" aria-label={`Energy charts. Tap a bar or use the left and right arrow keys to read a ${groupingSingular[grouping]}.`} aria-describedby={readoutId} {...scrub.groupProps}>
        {!fixedView&&<div className="section-heading chart-heading">
          <div><h3>{view==='intake'?'Intake and maintenance':'Surplus or deficit'}</h3></div>
          {!fixedView&&<SegmentedControl<EnergyView> layout="equal" className="chart-view-toggle" label="Energy chart display" value={view} onChange={setView} options={[
            {value:'intake',label:<><span className="tab-label-full">Intake and maintenance</span><span className="tab-label-short">Intake</span></>,ariaLabel:'Intake and maintenance'},
            {value:'balance',label:<><span className="tab-label-full">Surplus or deficit</span><span className="tab-label-short">Balance</span></>,ariaLabel:'Surplus or deficit'}
          ]}/>}
        </div>}
        <EnergyReadout id={readoutId} row={selected} grouping={grouping} energyUnit={units.energy}/>
        <BarChartNav range={visibleSpan} unit={energyLabel(units.energy)} viewport={viewport} pager={groupingPlural[grouping]}/>
        {view==='intake'?<div className="chart-block">
          <p className="sr-only">Bars are the calories you logged. The line is your estimated maintenance: roughly what keeps your weight steady.</p>
          <IntakeChart {...chartProps}/>
          <ul className="chart-legend is-spare" aria-label="Intake chart key">
            {hasIntake&&<li><span className="legend-swatch swatch-intake" aria-hidden="true"/>Logged intake</li>}
            {hasMaintenance&&<li><span className="legend-line swatch-maintenance" aria-hidden="true"/>Maintenance</li>}
            {rows.some(row=>row.intake==null)&&<li><span className="legend-swatch swatch-missing" aria-hidden="true"/>No food</li>}
          </ul>
        </div>:<div className="chart-block">
          <p className="sr-only">Logged intake minus estimated maintenance. Above zero you ate more than you burned; below zero, less.{grouped?' Faded bars cover only days with a known balance.':''}</p>
          <BalanceChart {...chartProps}/>
          <ul className="chart-legend is-spare" aria-label="Surplus or deficit chart key">
            {rows.some(row=>row.balance!=null&&row.balance>=0)&&<li><span className="legend-swatch swatch-surplus" aria-hidden="true"/>Surplus</li>}
            {rows.some(row=>row.balance!=null&&row.balance<0)&&<li><span className="legend-swatch swatch-deficit" aria-hidden="true"/>Deficit</li>}
            {rows.some(row=>row.balance==null)&&<li><span className="legend-swatch swatch-missing" aria-hidden="true"/>Not known</li>}
          </ul>
          {grouped&&rows.some(row=>row.balance!=null&&(row.balanceDays??row.days)<row.days)&&<p className="chart-legend"><span className="legend-swatch swatch-surplus partial-bar" aria-hidden="true"/>Part of the period</p>}
        </div>}
      </div>:view==='balance'&&hasIntake
        ?<EmptyState plot="bars" title="No balance yet" description="It needs one finished day and a maintenance estimate."/>
        :<EmptyState plot="bars" title="No food in this period" description="Food you log shows here."/>}
    </>}
  </section>;
}
