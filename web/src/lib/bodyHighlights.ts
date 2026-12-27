import type {BodyMeasurementKey,BodyRecord,WeightUnit} from '../types';
import {number} from './format';
import {allMeasurementKeys,circumferenceUnitFor,fromCentimetres,measurementLabel} from './bodyMeasurements';
import {displayWeight,weightLabel} from './units';

export type BodyHighlight={
  key:'weight'|'bodyFatPercent'|'waistCm';
  label:string;
  /** The formatted figure, or null when the record does not hold it. */
  value:string|null;
  unit:string;
};

/** A signed change with a true minus sign, or null when it rounds to nothing: "no change" is not worth a badge. */
export function signedChange(value:number|null,digits=1){
  if(value==null)return null;
  const magnitude=number(Math.abs(value),digits);
  return magnitude==='0'?null:(value<0?'−':'+')+magnitude;
}

/** The scale weight stored with a record, else the trend; records from before snapshots hold neither. */
const recordWeight=(record:BodyRecord)=>record.weightContext?.scaleKg??record.weightContext?.trendKg??null;

/** The three figures people look a record up by, always in the same order so rows line up. */
export function bodyHighlights(record:BodyRecord,weightUnit:WeightUnit):BodyHighlight[]{
  const unit=circumferenceUnitFor(weightUnit);
  const weight=recordWeight(record);
  const {bodyFatPercent,waistCm}=record.measurements;
  return [
    {key:'weight',label:'Weight',value:weight==null?null:displayWeight(weight,weightUnit,1),unit:weightLabel(weightUnit)},
    {key:'bodyFatPercent',label:'Body fat',value:bodyFatPercent==null?null:number(bodyFatPercent,1),unit:'%'},
    {key:'waistCm',label:measurementLabel('waistCm'),value:waistCm==null?null:number(fromCentimetres(waistCm,unit),1),unit},
  ];
}

export type LatestFigure={
  key:BodyMeasurementKey;
  label:string;
  value:string;
  unit:string;
  date:string;
  /** Change from the reading before it; null when there is none, or when it rounds to nothing. */
  change:string|null;
  since:string|null;
  /** The readings on file that compare with this one, in the unit shown, oldest first. */
  readings:{date:string;value:number}[];
};

/** What the summary shows first; anything else recorded follows in form order. */
const SUMMARY_ORDER:BodyMeasurementKey[]=['bodyFatPercent','waistCm','hipsCm','chestCm'];

/**
 * The newest known value of the first few measurements the person keeps, across records ordered newest
 * first. A figure can come from an older record than its neighbour, so each keeps its own date.
 */
export function latestFigures(records:readonly BodyRecord[],weightUnit:WeightUnit,limit=3):LatestFigure[]{
  const unit=circumferenceUnitFor(weightUnit);
  const keys=[...SUMMARY_ORDER,...allMeasurementKeys.filter(key=>!SUMMARY_ORDER.includes(key))];
  return keys.flatMap(key=>{
    const known=records.filter(record=>record.measurements[key]!=null);
    const [latest,previous]=known;
    if(!latest)return [];
    const percent=key==='bodyFatPercent';
    const shown=(value:number)=>percent?value:fromCentimetres(value,unit);
    // Two body-fat methods read differently, so the gap between them is not a change in the body.
    const comparable=previous&&(!percent||(latest.bodyFatMethod??null)===(previous.bodyFatMethod??null));
    const difference=comparable?shown(latest.measurements[key]!-previous.measurements[key]!):null;
    return [{key,label:measurementLabel(key),value:number(shown(latest.measurements[key]!),1),unit:percent?'%':unit,
      date:latest.date,change:signedChange(difference),since:comparable?previous.date:null,
      // A line across two methods would draw a jump the body never made.
      readings:(percent?known.filter(record=>(record.bodyFatMethod??null)===(latest.bodyFatMethod??null)):known).map(record=>({date:record.date,value:shown(record.measurements[key]!)})).reverse()}];
  }).slice(0,limit);
}
