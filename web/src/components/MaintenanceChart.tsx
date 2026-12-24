import {useId,useMemo} from 'react';
import {Flame,Pause,TrendingUp} from 'lucide-react';
import {EmptyState} from './ui/EmptyState';
import type {EnergyUnit,ProgressEstimatePoint} from '../types';
import {displayEnergy,energyLabel,energyValue,signedEnergy} from '../lib/units';
import {dateAxisOffsets,dateAxisStep} from '../lib/barChart';
import {dateSpan} from '../lib/chartLabels';
import {monthYear,number,shortDate} from '../lib/format';
import {holdLabel,holdRuns,lineRuns,maintenanceDays,maintenanceTicks,MIN_AXIS_RADIUS_KCAL,type MaintenanceDay} from '../lib/maintenanceTrend';
import {BAR_AXIS_WIDTH,BarChartFrame,BarChartNav} from './ui/BarChartFrame';
import {useBarViewport,useRevealBar} from './ui/useBarViewport';
import {useWindowTier} from './ui/useWindowTier';
import {useChartScrub} from './ui/useChartScrub';
import {ChartStats} from './ChartStats';
import {SingleReadout} from './ChartReadout';
import './maintenance-chart.css';

const TOP=14;
// The same narrowest day as the weight chart, so both scroll the same span on each window size.
const MIN_DAY_WIDTH:Record<ReturnType<typeof useWindowTier>,number>={compact:7,medium:6,expanded:5};

function Status({day}:{day:MaintenanceDay}){
  if(day.kcal==null)return <span className="maintenance-status">No estimate</span>;
  return day.hold
    ?<span className="maintenance-status is-holding"><Pause size={14} aria-hidden="true"/>{holdLabel[day.hold]}</span>
    :<span className="maintenance-status is-adapting"><TrendingUp size={14} aria-hidden="true"/>Adapting</span>;
}

/** Daily estimated maintenance, with the days the estimate was held shaded and drawn dashed. */
export function MaintenanceChart({points,energyUnit,rangeStart,rangeEnd}:{points:readonly ProgressEstimatePoint[];energyUnit:EnergyUnit;rangeStart:string;rangeEnd:string}){
  const tier=useWindowTier();
  const height=tier==='expanded'?240:200;
  const base=height-30;
  const readoutId=useId();
  const unit=energyLabel(energyUnit);
  const days=useMemo(()=>maintenanceDays(points,rangeStart,rangeEnd),[points,rangeStart,rangeEnd]);
  const holds=useMemo(()=>holdRuns(days),[days]);
  const lines=useMemo(()=>lineRuns(days),[days]);
  const viewport=useBarViewport(days.length,MIN_DAY_WIDTH[tier]);
  const {slot,inset,center:x,contentWidth,edges}=viewport;
  // Ticks are chosen in the display unit, so kilojoules get round numbers of their own.
  const estimates=days.flatMap(day=>day.kcal==null?[]:[day.kcal]);
  const latest=estimates.at(-1)!;
  const ticks=maintenanceTicks(estimates.map(kcal=>energyValue(kcal,energyUnit)!),energyValue(MIN_AXIS_RADIUS_KCAL,energyUnit)!);
  const low=ticks[0],high=ticks.at(-1)!;
  const axisY=(value:number)=>base-(value-low)/Math.max(1e-9,high-low)*(base-TOP);
  const y=(kcal:number)=>axisY(energyValue(kcal,energyUnit)!);
  const knownIndices=days.flatMap((day,index)=>day.kcal==null?[]:[index]);
  const scrub=useChartScrub(knownIndices.map(x),{tapToSelect:true});
  const selectedIndex=knownIndices[scrub.index]??-1;
  const selected=days[selectedIndex];
  useRevealBar(viewport,Math.max(0,selectedIndex));
  const dateLabel=dateAxisStep(slot)>=91?monthYear:shortDate;
  const labelIndices=days.length?dateAxisOffsets(days.length-1,slot)
    .filter((offset,index,all)=>index===0||dateLabel(days[offset].date)!==dateLabel(days[all[index-1]].date)):[];
  const visibleSpan=days.length?dateSpan(days[Math.min(edges.first,days.length-1)].date,days[Math.min(edges.last,days.length-1)].date):'';
  const path=(from:number,to:number)=>days.slice(from,to+1).map((day,offset)=>`${x(from+offset)},${y(day.kcal!)}`).join(' ');
  const axis=ticks.map(value=><text key={value} x={BAR_AXIS_WIDTH-8} y={axisY(value)+4} textAnchor="end">{number(value,0)}</text>);
  const heldDays=days.filter(day=>day.hold!=null).length;
  return <section className="panel maintenance-chart-panel">
    {selected?<>
      <ChartStats items={[
        {label:'Latest estimate',value:displayEnergy(latest,energyUnit),unit},
        {label:'Change',value:signedEnergy(latest-estimates[0],energyUnit),unit},
        {label:'Days adapting',value:String(estimates.length-heldDays),unit:`of ${estimates.length}`},
      ]}/>
      <SingleReadout id={readoutId} date={selected.date} label="Estimate" detail={<Status day={selected}/>}>
        {displayEnergy(selected.kcal,energyUnit)} <small>{unit}/day</small>
      </SingleReadout>
      <div className="chart-scrub" role="group" aria-label="Maintenance chart. Touch the chart or use the left and right arrow keys to read a date." aria-describedby={readoutId} {...scrub.groupProps}>
        <BarChartNav range={visibleSpan} unit={unit} viewport={viewport} pager="days"/>
        <BarChartFrame viewport={viewport} height={height} axis={axis} plotProps={scrub.svgProps}
          label={`Estimated maintenance across ${days.length} days; held on ${heldDays} of them.`}>
          {holds.map(run=><rect key={run.from} className="maintenance-hold-band" x={inset+run.from*slot} y={TOP-6} width={(run.to-run.from+1)*slot} height={base-TOP+6}/>)}
          {ticks.map(value=><line key={value} x1={0} y1={axisY(value)} x2={contentWidth} y2={axisY(value)} className="chart-grid"/>)}
          <line x1={x(selectedIndex)} x2={x(selectedIndex)} y1={TOP-6} y2={base} className="chart-crosshair"/>
          {lines.map(run=>run.from===run.to
            ?<circle key={run.from} cx={x(run.from)} cy={y(days[run.from].kcal!)} r={3} className={run.held?'maintenance-single-dot is-held':'maintenance-single-dot'}/>
            :<polyline key={run.from} points={path(run.from,run.to)} className={run.held?'maintenance-trend-line is-held':'maintenance-trend-line'}/>)}
          <circle cx={x(selectedIndex)} cy={y(selected.kcal!)} r={5.5} className={selected.hold?'maintenance-dot is-held':'maintenance-dot'}/>
          {labelIndices.map(index=>{
            const at=x(index);
            return <text key={index} x={at} y={height-6} textAnchor={at<26?'start':at>contentWidth-26?'end':'middle'}>{dateLabel(days[index].date)}</text>;
          })}
        </BarChartFrame>
      </div>
      <ul className="chart-legend" aria-label="Maintenance chart key">
        {days.some(day=>day.kcal!=null&&day.hold==null)&&<li><span className="legend-line swatch-maintenance-adapting" aria-hidden="true"/>Adapting</li>}
        {heldDays>0&&<li><span className="legend-swatch swatch-maintenance-hold" aria-hidden="true"/>Holding</li>}
      </ul>
    </>:<EmptyState icon={Flame} title="No estimate yet" description="Maintenance appears once you have logged enough food and weigh-ins."/>}
  </section>;
}
