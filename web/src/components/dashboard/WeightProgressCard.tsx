import {HistoryRange} from './HistoryRange';
import {useState,type ReactNode} from 'react';
import type {NutritionStore} from '../../useNutritionStore';
import type {ProgressPeriod,ProgressSummary} from '../../types';
import {displayWeight,signedWeight,unitsFor,weightLabel} from '../../lib/units';
import {progressPeriodOptions} from '../../lib/progress';
import {activeMaintenanceTarget} from '../../lib/maintenanceGoal';
import {Button} from '../ui/Button';
import {SkeletonBlock,SkeletonRegion,SkeletonStats} from '../ui/Skeleton';
import {SelectField} from '../ui/Field';
import {SwipeCarousel,type CarouselSlide} from '../ui/SwipeCarousel';
import {useDelayedPending} from '../ui/useDelayedPending';
import {DAY,MIN_DAY_WIDTH,WeightChart,type WeightChartView} from '../WeightChart';
import {useBarViewport} from '../ui/useBarViewport';
import {useWindowTier} from '../ui/useWindowTier';
import type {WeightProgress} from './useWeightProgress';

type Units=ReturnType<typeof unitsFor>;

function Stat({label,value,note}:{label:string;value:ReactNode;note?:string}){
  return <div><dt>{label}{note&&<><span className="energy-stat-sep" aria-hidden="true"> · </span><small>{note}</small></>}</dt><dd>{value}</dd></div>;
}

/** The figures that belong with each way of reading the weight chart. */
function WeightStats({view,summary,units}:{view:WeightChartView;summary:ProgressSummary;units:Units}){
  const stats=summary.weight.statistics;
  const pending=Boolean(stats.trendPending);
  const unit=<span className="unit">{weightLabel(units.weight)}</span>;
  const trend=<Stat label="Trend weight" value={<>{pending?'—':displayWeight(stats.latestTrendKg,units.weight,1)} {unit}</>} note={pending?'Pending sync':undefined}/>;
  const average=<Stat label="Average scale weight" value={<>{displayWeight(stats.averageKg,units.weight,1)} {unit}</>}/>;
  const change=<Stat label="Change in trend" value={<>{pending?'—':signedWeight(stats.trendChangeKg,units.weight)} {unit}</>} note={pending?'Pending sync':undefined}/>;
  const lowest=<Stat label="Lowest" value={<>{displayWeight(stats.minimumKg,units.weight,1)} {unit}</>}/>;
  const highest=<Stat label="Highest" value={<>{displayWeight(stats.maximumKg,units.weight,1)} {unit}</>}/>;
  return <dl className="energy-stats">{view==='scale'?<>{average}{lowest}{highest}</>:view==='trend'?<>{trend}{change}</>:<>{trend}{average}{change}</>}</dl>;
}

/**
 * Weight over a chosen period: swipe between the trend, the scale readings, and both together,
 * then the weigh-ins behind them. Adding, editing, and deleting a weigh-in stay on this card.
 */
export function WeightProgressCard({store,period,onPeriod,progress,view:controlledView,onView:onControlledView,onLogWeight}:{store:NutritionStore;period:ProgressPeriod;onPeriod:(period:ProgressPeriod)=>void;progress:WeightProgress;view?:WeightChartView;onView?:(view:WeightChartView)=>void;onLogWeight?:(trigger?:HTMLElement|null)=>void}){
  const {summary,error,loading}=progress;
  const pending=useDelayedPending(loading&&Boolean(summary));
  const state=store.state!;
  const units=unitsFor(state.settings);
  const savedView=state.settings?.weightChartView??'trend';
  const activeView=controlledView??savedView;
  const maintenanceTarget=activeMaintenanceTarget(state.plans);

  const series=summary?.weight.series??[];
  const first=series.length?series[0].date:undefined;
  const last=series.length?series.at(-1)!.date:undefined;
  const start=first?Date.parse(summary?.start&&summary.start<first?summary.start:first):0;
  const end=last?Date.parse(summary?.end&&summary.end>last?summary.end:last):0;
  const totalDays=series.length?Math.max(0,Math.round((end-start)/DAY)):0;
  const tier=useWindowTier();
  const rangeKey=summary?`${summary.period}:${summary.start}:${summary.end}`:'';
  const viewport=useBarViewport(totalDays+1,MIN_DAY_WIDTH[tier],rangeKey);
  const [selection,setSelection]=useState<{rangeKey:string;index:number}>();
  const scrubIndex=selection?.rangeKey===rangeKey?selection.index:last?Math.round((Date.parse(last)-start)/DAY):0;

  const handleViewChange=(newView:string)=>{
    onControlledView?.(newView as WeightChartView);
    if(!controlledView&&newView!==savedView){
      void store.mutate({
        kind:'settings',
        recordId:state.id,
        expectedRevision:state.settings?.revision??0,
        data:{weightChartView:newView as WeightChartView},
        delete:false
      });
    }
  };

  const chart=(view:WeightChartView)=>summary
    ?<><WeightStats view={view} summary={summary} units={units}/>
      <WeightChart view={view} series={summary.weight.series} weightUnit={units.weight} periodStart={summary.start} periodEnd={summary.end} viewport={viewport}
        maintenanceTarget={maintenanceTarget}
        selectedIndex={scrubIndex} onSelectIndex={index=>setSelection({rangeKey,index})}
        completeHistory={!summary.weight.historyUnavailable&&summary.weight.statistics.count===series.length}/></>
    :error?null:<SkeletonRegion label="Loading weight…">
      <SkeletonStats count={view==='trend'?2:3}/>
      <div className="weight-chart-panel" aria-hidden="true">
        <div className="chart-readout chart-readout-grid">
          <div className="chart-readout-date"><SkeletonBlock width={116}/></div>
          <dl>
            {Array.from({length:view==='both'?3:1},(_,index)=><div key={index}>
              <dt className={view==='both'?undefined:'sr-only'}><SkeletonBlock width={56} height={11}/></dt>
              <dd><SkeletonBlock width={60} height={20}/></dd>
            </div>)}
          </dl>
        </div>
      </div>
      <SkeletonBlock height={tier==='expanded'?300:214} radius={16}/>
    </SkeletonRegion>;
  const slides:CarouselSlide[]=[
    {id:'trend',ariaLabel:'Trend weight',content:chart('trend')},
    {id:'scale',ariaLabel:'Scale weight',content:chart('scale')},
    {id:'both',ariaLabel:'Trend and scale',content:chart('both')},
  ];
  return <section className="panel dashboard-wide-card weight-progress-card" aria-labelledby="dashboard-weight-title" data-pending={pending||undefined}>
    <div className="dashboard-card-head">
      <h3 id="dashboard-weight-title" className="dashboard-card-title">Weight</h3>
      {onLogWeight&&<Button variant="tertiary" size="sm" className="dashboard-inline-action dashboard-card-action" onClick={event=>onLogWeight(event.currentTarget)}>Add weigh-in</Button>}
    </div>
    {summary?.weight.statistics.count!=null&&summary.weight.statistics.count>series.length&&<p>Showing {series.length} of {summary.weight.statistics.count} readings, including local highs and lows. Choose a shorter range for daily detail.</p>}
    <HistoryRange key={period} label="Weight" period={period} onPeriod={onPeriod} zone={state.profile?.timeZone}/>
    <SwipeCarousel label="Weight view" slides={slides} activeId={activeView} onChange={handleViewChange} toolbar={<SelectField className="select-compact" label="Weight history period" value={period} onChange={value=>onPeriod(value as ProgressPeriod)}>
      {period.startsWith('range:')&&<option value={period}>Selected dates</option>}
      {progressPeriodOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
    </SelectField>}/>
  </section>;
}
