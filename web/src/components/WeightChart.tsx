import {useId,useMemo,useState} from 'react';
import {Scale} from 'lucide-react';
import {EmptyState} from './ui/EmptyState';
import {SegmentedControl} from './ui/SegmentedControl';
import type {ProgressWeightPoint,WeightUnit} from '../types';
import {displayWeight,weightLabel,weightValue} from '../lib/units';
import {dateAxisOffsets,dateAxisStep,niceTicks} from '../lib/barChart';
import {dateSpan} from '../lib/chartLabels';
import {monthYear,shortDate} from '../lib/format';
import {interpolateWeightTrend,scaleLineRuns} from '../lib/progress';
import {maintenanceBandKg} from '../lib/maintenanceGoal';
import {BAR_AXIS_WIDTH,BarChartFrame,BarChartNav} from './ui/BarChartFrame';
import {useBarViewport,useRevealBar,type BarViewport} from './ui/useBarViewport';
import {useWindowTier} from './ui/useWindowTier';
import {useChartScrub} from './ui/useChartScrub';
import {WeightReadout} from './WeightReadout';

export type WeightChartView='both'|'scale'|'trend';
type View=WeightChartView;
const TOP=16;
export const DAY=86400000;
/**
 * The narrowest a day may get before the chart scrolls instead of squeezing: a phone shows
 * about six weeks, half a desktop row six months, and longer periods scroll from the latest day.
 */
export const MIN_DAY_WIDTH:Record<ReturnType<typeof useWindowTier>,number>={compact:7,medium:6,expanded:2.3};
const isoDay=(time:number)=>new Date(time).toISOString().slice(0,10);

/** With `view` the caller chooses what is drawn and the chart's own title and switch are left out. */
export function WeightChart({series,weightUnit='kg',periodStart,periodEnd,view:fixedView,viewport:externalViewport,selectedIndex,onSelectIndex,completeHistory=true,maintenanceTarget}:{series:ProgressWeightPoint[];weightUnit?:WeightUnit;periodStart?:string;periodEnd?:string;view?:WeightChartView;viewport?:BarViewport;selectedIndex?:number;onSelectIndex?:(index:number)=>void;completeHistory?:boolean;maintenanceTarget?:number|null}){
  // A wide window has the room for a taller plot, so a month of weigh-ins reads as a trend, not a strip.
  const tier=useWindowTier();
  const height=tier==='expanded'?300:214;
  const base=height-30;
  const [chosenView,setView]=useState<View>('both');
  const view=fixedView??chosenView;
  const readoutId=useId();
  const gradientId=`trend-fill-${useId().replace(/[^\w-]/g,'')}`;
  const unit=weightLabel(weightUnit);
  // The axis spans the selected period, not just the first to last weigh-in, so a short period fills the chart through today.
  const first=series.length?series[0].date:undefined;
  const last=series.length?series.at(-1)!.date:undefined;
  const start=first?Date.parse(periodStart&&periodStart<first?periodStart:first):0;
  const end=last?Date.parse(periodEnd&&periodEnd>last?periodEnd:last):0;
  const totalDays=series.length?Math.max(0,Math.round((end-start)/DAY)):0;
  // One slot per calendar day, so weigh-ins keep their true spacing; each window shows the same days as the Energy charts.
  const internalViewport=useBarViewport(totalDays+1,MIN_DAY_WIDTH[tier]);
  const viewport=externalViewport??internalViewport;
  const {slot,center,contentWidth,edges}=viewport;
  const dayOf=(date:string)=>Math.round((Date.parse(date)-start)/DAY);
  const x=(date:string)=>center(dayOf(date));
  // Ticks are chosen across both scale and trend in the display unit so switching views keeps a steady axis and gridlines.
  const band=maintenanceTarget==null?null:{low:maintenanceTarget-maintenanceBandKg,high:maintenanceTarget+maintenanceBandKg};
  const rangeLabel=band?`${displayWeight(band.low,weightUnit,1)}–${displayWeight(band.high,weightUnit,1)} ${unit}`:'';
  const readings=series.flatMap(point=>[point.scaleKg,point.trendKg]).filter((value):value is number=>value!==null);
  const shown=(band?[...readings,band.low,band.high]:readings).map(kg=>weightValue(kg,weightUnit)!);
  const ticks=shown.length?niceTicks(Math.min(...shown),Math.max(...shown),4):[0,1];
  const low=ticks[0],high=ticks.at(-1)!;
  const valueY=(value:number)=>base-(value-low)/Math.max(1e-9,high-low)*(base-TOP);
  const y=(kg:number)=>valueY(weightValue(kg,weightUnit)!);
  const trendPoints=useMemo(()=>series.filter(point=>point.trendKg!==null),[series]);
  const line=(points:ProgressWeightPoint[],field:'scaleKg'|'trendKg')=>points.map(point=>`${x(point.date)},${y(point[field]!)}`).join(' ');
  const area=(points:ProgressWeightPoint[])=>`M${x(points[0].date)} ${base} ${points.map(point=>`L${x(point.date)} ${y(point.trendKg!)}`).join(' ')} L${x(points.at(-1)!.date)} ${base} Z`;
  const positions=useMemo(()=>Array.from({length:totalDays+1},(_,index)=>center(index)),[totalDays,slot]);
  const plotted=useMemo(()=>interpolateWeightTrend(series),[series]);
  const pointsByDate=useMemo(()=>new Map(plotted.map(point=>[point.date,point])),[plotted]);
  // Newer readings outside the trend leave it where it was: it is held to the last of them, drawn apart from the calculated line.
  const lastTrend=trendPoints.at(-1);
  const lastPlotted=plotted.filter(point=>point.trendKg!==null).at(-1);
  const held=lastTrend&&lastPlotted&&lastPlotted.date>lastTrend.date?[lastTrend,lastPlotted]:null;
  const scaleRuns=useMemo(()=>scaleLineRuns(series),[series]);
  const hasOutside=series.some(point=>point.outsideTrend);
  const scrub=useChartScrub(positions,{tapToSelect:true,selectedIndex,onSelectIndex});
  const selectedDate=isoDay(start+scrub.index*DAY);
  const selected=pointsByDate.get(selectedDate);
  const interpolated=selected?.trendKg!=null&&!(held&&selectedDate>held[0].date)&&series.some(point=>point.date===selectedDate&&point.trendKg===null);
  const noWeighIn=completeHistory?'No weigh-in':'No weigh-in shown';
  useRevealBar(viewport,scrub.index);
  // Dots shrink with the day width so neighbouring weigh-ins never merge into a smear.
  const dotRadius=Math.max(1.75,Math.min(2.75,slot*.42));
  const dot=(point:ProgressWeightPoint,isSelected:boolean)=><circle key={`scale-${point.date}`} cx={x(point.date)} cy={y(point.scaleKg)} r={isSelected?5:dotRadius} className={`scale-dot${point.outsideTrend?' is-outside':''}${isSelected?' is-selected':''}`}/>;
  // Up to 400 dots: scrubbing swaps only the selected one, so React skips the unchanged elements.
  // x and y derive only from these values.
  const dots=useMemo(()=>series.map(point=>dot(point,false)),[series,slot,start,low,high,weightUnit]);
  // Labels sit on whole days and stay apart; long periods label months instead of days, and a month shows once.
  const dateLabel=dateAxisStep(slot)>=91?monthYear:shortDate;
  const labelDates=series.length?dateAxisOffsets(totalDays,slot)
    .map(offset=>isoDay(start+offset*DAY))
    .filter((date,index,all)=>index===0||dateLabel(date)!==dateLabel(all[index-1])):[];
  const visibleSpan=series.length?dateSpan(isoDay(start+Math.min(edges.first,totalDays)*DAY),isoDay(start+Math.min(edges.last,totalDays)*DAY)):'';
  const viewName=view==='both'?'Scale and trend':view==='scale'?'Scale':'Trend';
  const axis=ticks.map(value=><text key={value} x={BAR_AXIS_WIDTH-8} y={valueY(value)+4} textAnchor="end">{value.toLocaleString('en-MY',{maximumFractionDigits:1})}</text>);
  return <section className="panel weight-chart-panel">{!fixedView&&<div className="section-heading"><div><h2>Weight</h2></div>
    <SegmentedControl<View> layout="equal" className="chart-view-toggle" label="Weight chart display" value={view} onChange={setView} options={[
      {value:'both',label:'Both',ariaLabel:'Both'},
      {value:'scale',label:<><span className="tab-label-full">Scale weight</span><span className="tab-label-short">Scale</span></>,ariaLabel:'Scale weight'},
      {value:'trend',label:<><span className="tab-label-full">Trend weight</span><span className="tab-label-short">Trend</span></>,ariaLabel:'Trend weight'}
    ]}/></div>}
    {series.length?<>
    <WeightReadout id={readoutId} date={selectedDate} point={selected} interpolated={interpolated} view={view} weightUnit={weightUnit} noWeighIn={noWeighIn}/>
    <div className="chart-scrub" role="group" aria-label="Weight chart. Touch the chart or use the left and right arrow keys to read a date." aria-describedby={readoutId} {...scrub.groupProps}>
    <BarChartNav range={visibleSpan} unit={unit} viewport={viewport} pager="days"/>
    <BarChartFrame viewport={viewport} height={height} axis={axis} plotProps={scrub.svgProps}
      label={`${viewName} weight chart across ${series.length} weigh-ins.${band?` Current maintenance range ${rangeLabel}.`:''}`}>
      <defs><linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" className="trend-fill-start"/><stop offset="100%" className="trend-fill-end"/></linearGradient></defs>
      {band&&<>
        <rect className="weight-maintenance-band" x={0} y={y(band.high)} width={contentWidth} height={y(band.low)-y(band.high)}/>
        {[band.low,band.high].map(bound=><line key={bound} className="weight-maintenance-bound" x1={0} x2={contentWidth} y1={y(bound)} y2={y(bound)}/>)}
      </>}
      {ticks.map(value=><line key={value} x1={0} y1={valueY(value)} x2={contentWidth} y2={valueY(value)} className="chart-grid"/>)}
      {view!=='scale'&&trendPoints.length>1&&<path d={area(held?[...trendPoints,held[1]]:trendPoints)} fill={`url(#${gradientId})`} className="trend-area"/>}
      <line x1={x(selectedDate)} x2={x(selectedDate)} y1={TOP-6} y2={base} className="chart-crosshair"/>
      {view!=='trend'&&<>
        <g className="scale-lines">{scaleRuns.map(run=><polyline key={run.points[0].date} points={line(run.points,'scaleKg')} className={run.loose?'scale-line is-loose':'scale-line'}/>)}</g>
        {series.map((point,index)=>point.date===selectedDate?dot(point,true):dots[index])}
      </>}
      {view!=='scale'&&<>
        {trendPoints.length>1&&<polyline points={line(trendPoints,'trendKg')} className="trend-line"/>}
        {held&&<polyline points={line(held,'trendKg')} className="trend-held-line"/>}
        {trendPoints.length===1&&trendPoints[0].date!==selectedDate&&<circle cx={x(trendPoints[0].date)} cy={y(trendPoints[0].trendKg!)} r={2.75} className="trend-dot"/>}
        {selected?.trendKg!=null&&<circle cx={x(selected.date)} cy={y(selected.trendKg)} r={5.5} className="trend-dot is-selected"/>}
      </>}
      {labelDates.map(date=>{
        const at=x(date);
        return <text key={date} x={at} y={height-6} textAnchor={at<26?'start':at>contentWidth-26?'end':'middle'}>{dateLabel(date)}</text>;
      })}
    </BarChartFrame>
    {view==='trend'&&trendPoints.length===0&&<p className="chart-plot-note">No trend to show yet. Scale weight has the readings.</p>}</div>
    {(!fixedView||view==='both'||band||hasOutside&&view==='scale')&&<ul className="chart-legend" aria-label="Weight chart key">
      {view!=='trend'&&(!fixedView||view==='both')&&<li><span className="legend-dot swatch-scale" aria-hidden="true"/>Scale weigh-in</li>}
      {view!=='scale'&&(!fixedView||view==='both')&&<li><span className="legend-line swatch-trend" aria-hidden="true"/>Trend</li>}
      {hasOutside&&view!=='trend'&&<li><span className="legend-dot swatch-outside" aria-hidden="true"/>Not in trend</li>}
      {band&&<li><span className="swatch-weight-maintenance" aria-hidden="true"/>Current maintenance range <strong>{rangeLabel}</strong></li>}
    </ul>}</>:<EmptyState icon={Scale} title="No weigh-ins yet" description="Log your weight to see your trend here."/>}
  </section>;
}
