import type {ProgressEnergyBucket,EnergyUnit} from '../types';
import {energyValue} from '../lib/units';
import {number} from '../lib/format';
import {niceStep,niceTicks,steppedPath} from '../lib/barChart';
import {bucketAxisLabel,type BucketGrouping} from '../lib/chartLabels';
import {BAR_AXIS_WIDTH,BarChartFrame,SelectedSlot} from './ui/BarChartFrame';
import type {BarViewport} from './ui/useBarViewport';

const HEIGHT=206;
const TOP=12;
const BASE=164;
const LABEL_Y=182;
// The selected column spans the plot and the two-line date label under it.
const SLOT_TOP=TOP-8;
const SLOT_BOTTOM=HEIGHT-2;

type ChartProps={rows:readonly ProgressEnergyBucket[];grouping:BucketGrouping;energyUnit:EnergyUnit;viewport:BarViewport;selected:number;plotProps:React.SVGProps<SVGSVGElement>};

function barWidth(slot:number){
  return Math.max(6,Math.min(28,slot*.56));
}

/** Day/week/month labels under each bar. */
function SlotLabels({rows,grouping,slot,selected}:{rows:readonly ProgressEnergyBucket[];grouping:BucketGrouping;slot:number;selected:number}){
  return <>
    {rows.map((row,index)=>{
      const [top,bottom]=bucketAxisLabel(row.date,grouping);
      const center=slot*(index+.5);
      return <text key={row.date} className={index===selected?'bar-axis-label is-selected':'bar-axis-label'} x={center} y={LABEL_Y} textAnchor="middle">
        <tspan x={center}>{top}</tspan>
        {bottom&&<tspan x={center} dy="14">{bottom}</tspan>}
      </text>;
    })}
  </>;
}

/** Logged intake as bars against estimated maintenance as one stepped line. Ticks are round in the display unit. */
export function IntakeChart({rows,grouping,energyUnit,viewport,selected,plotProps}:ChartProps){
  const peak=Math.max(500,...rows.flatMap(row=>[row.intake??0,row.maintenance??0]));
  const ticks=niceTicks(0,energyValue(peak,energyUnit)!,4);
  const ceiling=ticks.at(-1)!;
  const axisY=(value:number)=>BASE-value/ceiling*(BASE-TOP);
  const y=(kcal:number)=>axisY(energyValue(kcal,energyUnit)!);
  const {slot,contentWidth}=viewport;
  const bar=barWidth(slot);
  const axis=ticks.map(value=><text key={value} x={BAR_AXIS_WIDTH-8} y={axisY(value)+4} textAnchor="end">{number(value,0)}</text>);
  return <BarChartFrame viewport={viewport} height={HEIGHT} axis={axis} plotProps={plotProps}
    label={`Energy intake bars with the estimated maintenance line, grouped ${grouping}. ${rows.filter(row=>row.intake!=null).length} of ${rows.length} groups have logged intake.`}>
    <SelectedSlot index={selected} slot={slot} top={SLOT_TOP} bottom={SLOT_BOTTOM}/>
    {ticks.map(value=><line key={value} className={value===0?'chart-baseline':'chart-grid'} x1={0} x2={contentWidth} y1={axisY(value)} y2={axisY(value)}/>)}
    <SlotLabels rows={rows} grouping={grouping} slot={slot} selected={selected}/>
    {rows.map((row,index)=>{
      const x=slot*(index+.5)-bar/2;
      if(row.intake==null)return <rect key={row.date} className="bar-missing" x={x} y={BASE-3} width={bar} height={3} rx={1.5}/>;
      const top=y(row.intake);
      return <rect key={row.date} className="energy-intake" x={x} y={top} width={bar} height={Math.max(2,BASE-top)} rx={Math.min(6,bar/2.2)}/>;
    })}
    <path className="maintenance-line" d={steppedPath(rows.map(row=>row.maintenance),slot,y)}/>
  </BarChartFrame>;
}

/** Intake minus maintenance, diverging from a zero line. */
export function BalanceChart({rows,grouping,energyUnit,viewport,selected,plotProps}:ChartProps){
  const extent=energyValue(Math.max(250,...rows.map(row=>Math.abs(row.balance??0))),energyUnit)!;
  const step=niceStep(extent,2);
  const limit=Math.ceil(extent/step)*step;
  const middle=(TOP+BASE)/2;
  const axisY=(value:number)=>middle-value/limit*(middle-TOP);
  const y=(kcal:number)=>axisY(energyValue(kcal,energyUnit)!);
  const {slot,contentWidth}=viewport;
  const bar=barWidth(slot);
  const ticks=[limit,limit/2,0,-limit/2,-limit];
  const signed=(value:number)=>value===0?'0':`${value>0?'+':'−'}${number(Math.abs(value),0)}`;
  const axis=ticks.map(value=><text key={value} x={BAR_AXIS_WIDTH-8} y={axisY(value)+4} textAnchor="end">{signed(value)}</text>);
  return <BarChartFrame viewport={viewport} height={HEIGHT} axis={axis} plotProps={plotProps}
    label={`Surplus or deficit by ${grouping==='daily'?'day':grouping==='weekly'?'week':'month'}. Bars above zero are a surplus, below zero a deficit.${grouping!=='daily'?' Faded bars include only days with known balance.':''}`}>
    <SelectedSlot index={selected} slot={slot} top={SLOT_TOP} bottom={SLOT_BOTTOM}/>
    {ticks.map(value=><line key={value} className={value===0?'chart-baseline':'chart-grid'} x1={0} x2={contentWidth} y1={axisY(value)} y2={axisY(value)}/>)}
    <SlotLabels rows={rows} grouping={grouping} slot={slot} selected={selected}/>
    {rows.map((row,index)=>{
      const x=slot*(index+.5)-bar/2;
      if(row.balance==null)return <rect key={row.date} className="bar-missing" x={x} y={middle-1.5} width={bar} height={3} rx={1.5}/>;
      const end=y(row.balance);
      return <rect key={row.date} opacity={grouping!=='daily'&&(row.balanceDays??row.days)<row.days?0.55:1} className={row.balance>=0?'energy-surplus':'energy-deficit'} x={x} y={Math.min(middle,end)} width={bar} height={Math.max(2,Math.abs(end-middle))} rx={Math.min(6,bar/2.2)}/>;
    })}
  </BarChartFrame>;
}
