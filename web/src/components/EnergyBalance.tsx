import {useId,useState} from 'react';
import {Flame} from 'lucide-react';
import {EmptyState} from './ui/EmptyState';
import type {NutritionStore} from '../useNutritionStore';
import type {ProgressSummary} from '../types';
import {unitsFor} from '../lib/units';
import {energyDisplay} from '../lib/energyDisplay';
import {dateSpan} from '../lib/chartLabels';
import {SegmentedControl} from './ui/SegmentedControl';
import {useChartScrub} from './ui/useChartScrub';
import {useBarViewport,useRevealBar,type BarViewport} from './ui/useBarViewport';
import {BarChartNav} from './ui/BarChartFrame';
import {BalanceChart,IntakeChart} from './EnergyBalanceCharts';
import {EnergyReadout,type EnergyView} from './EnergyReadout';
import {EnergyStats} from './EnergyStats';
import {SkeletonBlock,SkeletonChart,SkeletonRegion,SkeletonStats} from './ui/Skeleton';

const groupingSingular={daily:'day',weekly:'week',monthly:'month'} as const;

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
  const scrub=useChartScrub(rows.map((_,index)=>viewport.slot*(index+.5)),{tapToSelect:true,selectedIndex,onSelectIndex});
  useRevealBar(viewport,scrub.index);
  const selected=rows[scrub.index];
  const readoutId=useId();
  const [chosenView,setView]=useState<EnergyView>('intake');
  const view=fixedView??chosenView;
  const visibleSpan=rows.length?dateSpan(rows[viewport.edges.first]?.date??rows[0].date,rows[viewport.edges.last]?.end??rows.at(-1)!.end):'';
  const chartProps={rows,grouping,energyUnit:units.energy,viewport,selected:scrub.index,plotProps:scrub.svgProps};
  return <section className="panel energy-history">
    {!fixedView&&<div className="section-heading"><div><h2>Energy balance</h2>{summary?<p>{dateSpan(summary.start,summary.end)}</p>:<SkeletonBlock width={150} height={12} className="skeleton-subtitle"/>}</div></div>}
    {!summary&&!error&&<SkeletonRegion label="Loading energy balance…">
      <SkeletonStats count={3}/>
      <div className="chart-readout energy-readout" aria-hidden="true">
        <div className="energy-readout-head">
          <div className="chart-readout-date"><SkeletonBlock width={112}/></div>
          <SkeletonBlock width={84} height={26} radius={999}/>
        </div>
        <dl className="energy-readout-cells">
          {[0,1,2].map(index=><div key={index}>
            <dt><SkeletonBlock width={74} height={12}/></dt>
            <dd><SkeletonBlock width={75} height={23}/></dd>
            {index===2&&<small><SkeletonBlock width={90} height={12}/></small>}
          </div>)}
        </dl>
      </div>
      <SkeletonChart height={240}/>
    </SkeletonRegion>}
    {summary&&<>
      <EnergyStats stats={stats} energyUnit={units.energy}/>
      {grouped&&<SegmentedControl<'average'|'total'> id={readoutId+'-mode'} layout="equal" label="Chart values" value={mode} onChange={setMode} options={[{value:'average',label:'Daily averages'},{value:'total',label:'Totals'}]}/>}
      {grouped&&<small>Intake uses logged days. Balance uses complete days with a maintenance estimate. Older estimates stay as recorded after 90 days.</small>}
      {rows.length?<div className="chart-scrub energy-charts" role="group" aria-label={`Energy charts. Tap a bar or use the left and right arrow keys to read a ${groupingSingular[grouping]}.`} aria-describedby={readoutId} {...scrub.groupProps}>
        {!fixedView&&<div className="section-heading chart-heading">
          <div><h3>{view==='intake'?'Intake and maintenance':'Surplus or deficit'}</h3></div>
          {!fixedView&&<SegmentedControl<EnergyView> layout="equal" className="chart-view-toggle" label="Energy chart display" value={view} onChange={setView} options={[
            {value:'intake',label:<><span className="tab-label-full">Intake and maintenance</span><span className="tab-label-short">Intake</span></>,ariaLabel:'Intake and maintenance'},
            {value:'balance',label:<><span className="tab-label-full">Surplus or deficit</span><span className="tab-label-short">Balance</span></>,ariaLabel:'Surplus or deficit'}
          ]}/>}
        </div>}
        <EnergyReadout id={readoutId} row={selected} grouping={grouping} energyUnit={units.energy} view={view}/>
        <BarChartNav range={visibleSpan}/>
        {view==='intake'?<div className="chart-block">
          <p className="sr-only">Bars are the calories you logged. The line is your estimated maintenance: roughly what keeps your weight steady.</p>
          <IntakeChart {...chartProps}/>
          <ul className="chart-legend" aria-label="Intake chart key">
            <li><span className="legend-swatch swatch-intake" aria-hidden="true"/>Logged intake</li>
            <li><span className="legend-swatch swatch-partial" aria-hidden="true"/>Partly logged</li>
            <li><span className="legend-line swatch-maintenance" aria-hidden="true"/>Maintenance</li>
            <li><span className="legend-swatch swatch-missing" aria-hidden="true"/>Nothing logged</li>
          </ul>
        </div>:<div className="chart-block">
          <p className="sr-only">Logged intake minus estimated maintenance. Above zero you ate more than you burned; below zero, less. Partial bars include only days with a known balance.</p>
          <BalanceChart {...chartProps}/>
          <ul className="chart-legend" aria-label="Surplus or deficit chart key">
            <li><span className="legend-swatch swatch-surplus" aria-hidden="true"/>Surplus</li>
            <li><span className="legend-swatch swatch-deficit" aria-hidden="true"/>Deficit</li>
            <li>Faded bars cover part of the period</li>
            <li><span className="legend-swatch swatch-missing" aria-hidden="true"/>Not known</li>
          </ul>
        </div>}
      </div>:<EmptyState icon={Flame} title="No energy data in this period" description="Log food in this period to compare intake with maintenance."/>}
    </>}
  </section>;
}
