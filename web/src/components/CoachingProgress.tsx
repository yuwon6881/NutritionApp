import {useId,useMemo} from 'react';
import type {NutritionStore} from '../useNutritionStore';
import type {ProgressEstimatePoint} from '../types';
import {displayEnergy,energyLabel,energyValue,unitsFor} from '../lib/units';
import {dateAxisOffsets,dateAxisStep,niceTicks,steppedPath} from '../lib/barChart';
import {dateSpan} from '../lib/chartLabels';
import {monthYear,number,readoutDate,shortDate} from '../lib/format';
import {coachingDays,knownRuns,targetGapLabel,type CoachingDay} from '../lib/coachingChart';
import {EmptyState} from './ui/EmptyState';
import {BAR_AXIS_WIDTH,BarChartFrame,BarChartNav} from './ui/BarChartFrame';
import {useBarViewport,useRevealBar} from './ui/useBarViewport';
import {useWindowTier} from './ui/useWindowTier';
import {useChartScrub} from './ui/useChartScrub';
import './coaching-chart.css';

const TOP=14;
// The same narrowest day as the maintenance view, so both views of the card scroll the same span.
const MIN_DAY_WIDTH:Record<ReturnType<typeof useWindowTier>,number>={compact:7,medium:6,expanded:5};

/**
 * The coach's guidance by day: estimated maintenance, the accepted plan's daily target as a step
 * that moves only when a new plan is accepted, and the coach's provisional goal. The readout names
 * the gap between target and maintenance, so a target below the line reads as the planned deficit.
 */
export function CoachingProgress({store,points,rangeStart,rangeEnd}:{store:NutritionStore;points:readonly ProgressEstimatePoint[];rangeStart:string;rangeEnd:string}){
  const state=store.state!;
  const energyUnit=unitsFor(state.settings).energy;
  const unit=energyLabel(energyUnit);
  const tier=useWindowTier();
  const height=tier==='expanded'?240:200;
  const base=height-30;
  const readoutId=useId();
  const days=useMemo(()=>coachingDays(points,state.acceptedTargetIntervals??[],rangeStart,rangeEnd),[points,state.acceptedTargetIntervals,rangeStart,rangeEnd]);
  const viewport=useBarViewport(days.length,MIN_DAY_WIDTH[tier]);
  const {slot,inset,center:x,contentWidth,edges}=viewport;
  const known=days.flatMap(day=>[day.maintenance,day.goal,day.target].filter((value):value is number=>value!=null));
  const convert=(kcal:number)=>energyValue(kcal,energyUnit)!;
  const ticks=known.length?niceTicks(convert(Math.min(...known)-50),convert(Math.max(...known)+50),4):[0,1];
  const low=ticks[0],high=ticks.at(-1)!;
  const axisY=(value:number)=>base-(value-low)/Math.max(1e-9,high-low)*(base-TOP);
  const y=(kcal:number)=>axisY(convert(kcal));
  const scrub=useChartScrub(days.map((_,index)=>x(index)),{tapToSelect:viewport.scrollable});
  const selectedIndex=days.length?Math.min(scrub.index,days.length-1):-1;
  const selected:CoachingDay|undefined=days[selectedIndex];
  useRevealBar(viewport,Math.max(0,selectedIndex));
  if(!selected)return <section className="panel coaching-progress">
    <EmptyState plot="line" title="No guidance yet" description="It starts with your first accepted plan."/>
  </section>;

  const series=(pick:(day:CoachingDay)=>number|null)=>knownRuns(days.map(pick)).map(run=>({
    from:run.from,
    to:run.to,
    cx:x(run.from),
    cy:y(pick(days[run.from])!),
    points:days.slice(run.from,run.to+1).map((day,offset)=>`${x(run.from+offset)},${y(pick(day)!)}`).join(' '),
  }));
  const maintenance=series(day=>day.maintenance);
  const goal=series(day=>day.goal);
  const target=steppedPath(days.map(day=>day.target),slot,y,inset);
  const hasGoal=goal.length>0;
  const gap=targetGapLabel(selected,convert,unit);
  const dateLabel=dateAxisStep(slot)>=91?monthYear:shortDate;
  const labelIndices=dateAxisOffsets(days.length-1,slot)
    .filter((offset,index,all)=>index===0||dateLabel(days[offset].date)!==dateLabel(days[all[index-1]].date));
  const visibleSpan=dateSpan(days[Math.min(edges.first,days.length-1)].date,days[Math.min(edges.last,days.length-1)].date);
  const axis=ticks.map(value=><text key={value} x={BAR_AXIS_WIDTH-8} y={axisY(value)+4} textAnchor="end">{number(value,0)}</text>);
  const figure=(value:number|null)=>value==null?<span className="is-unknown">—</span>:<>{displayEnergy(value,energyUnit)} <span className="unit">{unit}/day</span></>;
  const dots:[number|null,string][]=[[selected.target,'coaching-dot is-target'],[selected.maintenance,'coaching-dot is-maintenance']];
  return <section className="panel coaching-progress">
    <div id={readoutId} className="chart-readout energy-readout" aria-live="polite">
      <div className="energy-readout-head">
        <strong className="chart-readout-date"><time dateTime={selected.date}>{readoutDate(selected.date)}</time></strong>
        {gap&&<span className="energy-readout-status is-strong coaching-gap-badge">{gap}</span>}
      </div>
      <dl className="energy-readout-cells is-energy">
        <div><dt><span className="legend-line swatch-coaching-maintenance" aria-hidden="true"/>Maintenance</dt><dd>{figure(selected.maintenance)}</dd></div>
        <div><dt><span className="legend-line swatch-coaching-target" aria-hidden="true"/>Target</dt><dd>{figure(selected.target)}</dd>{selected.target==null&&<small>No plan</small>}</div>
        {hasGoal&&<div><dt><span className="legend-line swatch-coaching-goal" aria-hidden="true"/>Suggested</dt><dd>{figure(selected.goal)}</dd></div>}
      </dl>
    </div>
    <div className="chart-scrub" role="group" aria-label="Coaching guidance chart. Touch the chart or use the left and right arrow keys to read a date." aria-describedby={readoutId} {...scrub.groupProps}>
      <BarChartNav range={visibleSpan} unit={unit} viewport={viewport} pager="days"/>
      <BarChartFrame viewport={viewport} height={height} axis={axis} plotProps={scrub.svgProps}
        label={`Maintenance, accepted target${hasGoal?' and the coach\'s suggested intake':''} across ${days.length} days. Days without a figure stay unplotted.`}>
        {ticks.map(value=><line key={value} x1={0} y1={axisY(value)} x2={contentWidth} y2={axisY(value)} className="chart-grid"/>)}
        <line x1={x(selectedIndex)} x2={x(selectedIndex)} y1={TOP-6} y2={base} className="chart-crosshair"/>
        {target&&<path d={target} className="coaching-target-line"/>}
        {maintenance.map(run=>run.from===run.to
          ?<circle key={run.from} cx={run.cx} cy={run.cy} r={3} className="coaching-single-dot is-maintenance"/>
          :<polyline key={run.from} points={run.points} className="coaching-maintenance-line"/>)}
        {goal.map(run=>run.from===run.to
          ?<circle key={run.from} cx={run.cx} cy={run.cy} r={3} className="coaching-single-dot is-goal"/>
          :<polyline key={run.from} points={run.points} className="coaching-goal-line"/>)}
        {dots.map(([value,className])=>value==null?null:<circle key={className} cx={x(selectedIndex)} cy={y(value)} r={5} className={className}/>)}
        {labelIndices.map(index=>{
          const at=x(index);
          return <text key={index} x={at} y={height-6} textAnchor={at<26?'start':at>contentWidth-26?'end':'middle'}>{dateLabel(days[index].date)}</text>;
        })}
      </BarChartFrame>
    </div>
    <ul className="chart-legend is-spare" aria-label="Coaching chart key">
      <li><span className="legend-line swatch-coaching-maintenance" aria-hidden="true"/>Maintenance</li>
      <li><span className="legend-line swatch-coaching-target" aria-hidden="true"/>Target</li>
      {hasGoal&&<li><span className="legend-line swatch-coaching-goal" aria-hidden="true"/>Suggested</li>}
    </ul>
  </section>;
}
