import {useState} from 'react';
import {Plus} from 'lucide-react';
import type {NutritionStore} from '../../useNutritionStore';
import type {ProgressPeriod,ProgressSummary} from '../../types';
import {displayWeight,signedWeight,unitsFor,weightLabel} from '../../lib/units';
import {progressPeriodOptions} from '../../lib/progress';
import {activeMaintenanceTarget} from '../../lib/maintenanceGoal';
import {Button} from '../ui/Button';
import {SkeletonRegion} from '../ui/Skeleton';
import {SkeletonChart,SkeletonLegend,SkeletonReadout,SkeletonStats} from '../ui/ChartSkeletons';
import {EmptyState} from '../ui/EmptyState';
import {useArrived} from '../ui/useArrived';
import {SelectField} from '../ui/Field';
import {InfoHint} from '../ui/InfoHint';
import {SwipeCarousel,type CarouselSlide} from '../ui/SwipeCarousel';
import {useDelayedPending} from '../ui/useDelayedPending';
import {DAY,MIN_DAY_WIDTH,WeightChart,type WeightChartView} from '../WeightChart';
import {useBarViewport} from '../ui/useBarViewport';
import {useWindowTier} from '../ui/useWindowTier';
import type {WeightProgress} from './useWeightProgress';
import {ChartStats,type ChartStat} from '../ChartStats';
import {useCardView} from './useCardView';

type Units=ReturnType<typeof unitsFor>;

/** The figures that belong with each way of reading the weight chart. */
function WeightStats({view,summary,units}:{view:WeightChartView;summary:ProgressSummary;units:Units}){
  const stats=summary.weight.statistics;
  const pending=Boolean(stats.trendPending);
  const unit=weightLabel(units.weight);
  const trend:ChartStat={label:pending?'Trend pending':'Trend weight',value:pending?'—':displayWeight(stats.latestTrendKg,units.weight,1),unit};
  const average:ChartStat={label:view==='both'?'Scale average':'Average weight',value:displayWeight(stats.averageKg,units.weight,1),unit};
  const change:ChartStat={label:'Change',value:pending?'—':signedWeight(stats.trendChangeKg,units.weight),unit};
  const lowest:ChartStat={label:'Lowest',value:displayWeight(stats.minimumKg,units.weight,1),unit};
  const highest:ChartStat={label:'Highest',value:displayWeight(stats.maximumKg,units.weight,1),unit};
  return <ChartStats items={view==='scale'?[average,lowest,highest]:view==='trend'?[trend,change]:[trend,change,average]}/>;
}

/**
 * Weight over a chosen period: swipe between the trend, the scale readings, and both together,
 * then the weigh-ins behind them. Adding, editing, and deleting a weigh-in stay on this card.
 */
export function WeightProgressCard({store,period,onPeriod,progress,view:controlledView,onView:onControlledView,onLogWeight}:{store:NutritionStore;period:ProgressPeriod;onPeriod:(period:ProgressPeriod)=>void;progress:WeightProgress;view?:WeightChartView;onView?:(view:WeightChartView)=>void;onLogWeight?:(trigger?:HTMLElement|null)=>void}){
  const {summary,error,loading,outdated}=progress;
  // Only figures that are about to change to another period are dimmed; a refresh behind the same ones stays unseen.
  const pending=useDelayedPending(loading&&outdated);
  const arrived=useArrived(!summary);
  const state=store.state!;
  const units=unitsFor(state.settings);
  const [activeView,handleViewChange]=useCardView<WeightChartView>(store,'weightChartView','trend',controlledView,onControlledView);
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

  const chart=(view:WeightChartView)=>summary
    ?<>{series.length>0&&<WeightStats view={view} summary={summary} units={units}/>}
      <WeightChart view={view} series={summary.weight.series} weightUnit={units.weight} periodStart={summary.start} periodEnd={summary.end} viewport={viewport}
        maintenanceTarget={maintenanceTarget}
        selectedIndex={scrubIndex} onSelectIndex={index=>setSelection({rangeKey,index})}
        completeHistory={!summary.weight.historyUnavailable&&summary.weight.statistics.count===series.length}/></>
    :error?<EmptyState plot="line" title="Not available right now" description="Your weigh-ins are safe. Retry the connection above."/>
    :<SkeletonRegion label="Loading weight…" className="weight-chart-panel">
      <SkeletonStats count={view==='trend'?2:3}/>
      <SkeletonReadout cells={view==='both'?3:0}/>
      <SkeletonChart kind="line" height={tier==='expanded'?300:214}/>
      {view==='both'&&<SkeletonLegend/>}
    </SkeletonRegion>;
  const slides:CarouselSlide[]=[
    {id:'trend',ariaLabel:'Trend weight',tab:'Trend',content:chart('trend')},
    {id:'scale',ariaLabel:'Scale weight',tab:'Scale',content:chart('scale')},
    {id:'both',ariaLabel:'Trend and scale',tab:'Both',content:chart('both')},
  ];
  const sampledNote=summary?.weight.statistics.count!=null&&summary.weight.statistics.count>series.length
    ?`Showing ${series.length} of ${summary.weight.statistics.count} readings, including local highs and lows. Choose a shorter range for daily detail.`
    :null;
  return <section className="panel dashboard-wide-card weight-progress-card" data-arrived={arrived} aria-labelledby="dashboard-weight-title" data-pending={pending||undefined}>
    <div className="dashboard-card-head">
      <div className="dashboard-card-title-row">
        <h2 id="dashboard-weight-title" className="dashboard-card-title">Progress</h2>
        {sampledNote&&<InfoHint label="About sampled weigh-ins" text={sampledNote}/>}
      </div>
      <div className="dashboard-card-tools">
        <SelectField className="select-compact" label="Weight history period" value={period} onChange={value=>onPeriod(value as ProgressPeriod)}>
            {progressPeriodOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
          </SelectField>
        {onLogWeight&&<Button variant="tertiary" size="sm" aria-label="Add weigh-in" className="dashboard-inline-action dashboard-add-action dashboard-card-action" onClick={event=>onLogWeight(event.currentTarget)}><Plus size={16} aria-hidden="true"/><span>Add<span className="wide-word"> weigh-in</span></span></Button>}
      </div>
    </div>
    <SwipeCarousel label="Weight view" slides={slides} activeId={activeView} onChange={handleViewChange}/>
  </section>;
}
