import type {ReactNode} from 'react';
import type {ProgressWeightPoint,WeightUnit} from '../types';
import {readoutDate} from '../lib/format';
import {displayWeight,signedWeight,weightLabel} from '../lib/units';
import {outsideTrendLabel} from '../lib/weightContext';
import {SingleReadout} from './ChartReadout';
import type {WeightChartView} from './WeightChart';

/** The selected day over the weight chart: one figure for Trend or Scale, three cells for both together. */
export function WeightReadout({id,date,point,interpolated,view,weightUnit,noWeighIn}:{
  id:string;
  date:string;
  point?:ProgressWeightPoint;
  /** The trend was read between the surrounding weigh-ins rather than calculated for this day or held from the last one. */
  interpolated:boolean;
  view:WeightChartView;
  weightUnit:WeightUnit;
  noWeighIn:string;
}){
  const unit=weightLabel(weightUnit);
  const approx=interpolated?'≈ ':'';
  const trendKg=point?.trendKg;
  // The line under the date always says something, so a reason takes its place instead of moving the date.
  // A reading outside the trend says why, so a trend that did not follow it never looks broken.
  const outside=point?.outsideTrend?`${outsideTrendLabel(point.outsideTrend)} · not in trend`:undefined;
  if(view==='scale')return <SingleReadout id={id} date={date} detail={outside??'Scale weight'} label="Scale" absent={!point}>
    {point?`${displayWeight(point.scaleKg,weightUnit,1)} ${unit}`:noWeighIn}
  </SingleReadout>;
  if(view==='trend')return <SingleReadout id={id} date={date} detail={outside??(interpolated?'Between weigh-ins':'Trend weight')} label={interpolated?'Trend (interpolated)':'Trend'} absent={trendKg==null}>
    {trendKg!=null?`${approx}${displayWeight(trendKg,weightUnit,1)} ${unit}`:point?'Trend unavailable':noWeighIn}
  </SingleReadout>;
  const status=!point?noWeighIn:outside??(trendKg==null?'Trend unavailable':interpolated?'Between weigh-ins':null);
  const cell=(value:string|null):ReactNode=><dd className={value===null?'is-unknown':undefined}>{value===null?'—':`${value} ${unit}`}</dd>;
  return <div id={id} className="chart-readout energy-readout" aria-live="polite">
    <div className="energy-readout-head">
      <strong className="chart-readout-date"><time dateTime={date}>{readoutDate(date)}</time></strong>
      {status&&<span className="energy-readout-status">{status}</span>}
    </div>
    <dl className="energy-readout-cells">
      <div><dt><span className="legend-dot swatch-scale" aria-hidden="true"/>Scale</dt>{cell(point?displayWeight(point.scaleKg,weightUnit,1):null)}</div>
      <div><dt><span className="legend-line swatch-trend" aria-hidden="true"/>Trend</dt>{cell(trendKg!=null?`${approx}${displayWeight(trendKg,weightUnit,1)}`:null)}</div>
      <div><dt>Difference</dt>{cell(point&&trendKg!=null?signedWeight(point.scaleKg-trendKg,weightUnit):null)}</div>
    </dl>
  </div>;
}
