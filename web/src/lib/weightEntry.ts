import type {Weight,WeightContextCode,WeightUnit} from '../types';
import {sameRecord} from './recordEdit';
import {shortDate} from './format';
import {displayWeight,inputWeight,parseWeight,signedWeight,weightLabel} from './units';

export interface WeightEntryValues {date:string;kg:string;context:WeightContextCode|''}

/**
 * The values a freshly opened weigh-in dialog holds. The dialog's fields and its dirty baseline
 * must come from this one function: deriving the baseline separately left an untouched form
 * comparing itself against an empty baseline and asking to discard changes on its first close.
 */
export function weightEntryValues(
  date:string|undefined,
  current:string,
  weights:readonly Weight[],
  initial:Weight|undefined,
  unit:WeightUnit,
  initialWeightKg?:number,
):WeightEntryValues{
  const target=date??current;
  const existing=initial??weights.find(weight=>!weight.deleted&&weight.date===target);
  const prefilledKg=!initial&&initialWeightKg!=null?inputWeight(initialWeightKg,unit,2):undefined;
  return {date:existing?.date??target,kg:prefilledKg??(existing?inputWeight(existing.kg,unit,2):''),context:existing?.context??''};
}

export function weightEntryDirty(values:WeightEntryValues,baseline:WeightEntryValues){
  return values.date!==baseline.date||values.kg!==baseline.kg||values.context!==baseline.context;
}

/**
 * The saved copy of the weigh-in a form opened with, for as long as it holds the same values: this device's own save
 * may have been acknowledged meanwhile, under the identity of a weigh-in deleted earlier on that date. Other values
 * came from another device, so the form keeps the version it opened with and its save reaches conflict review.
 */
export function savedWeighIn(opened:Weight|undefined,weights:readonly Weight[]):Weight|undefined{
  const saved=opened&&(weights.find(weight=>weight.id===opened.id)??weights.find(weight=>weight.date===opened.date));
  return saved&&saved.revision>opened.revision&&sameRecord(opened,saved)?saved:opened;
}

/**
 * What stands under the weight being typed: the last weigh-in, then the change from it once the number is near enough
 * to be a whole weight. A half-typed "7" is not a loss of 70 kg.
 */
export function weighInHint(typed:string,previous:Weight|undefined,unit:WeightUnit):string|undefined{
  if(!previous)return undefined;
  const change=typed.trim()?parseWeight(typed,unit)-previous.kg:NaN;
  const label=weightLabel(unit);
  if(!(Math.abs(change)<=previous.kg*.1))return `Last: ${displayWeight(previous.kg,unit)} ${label}, ${shortDate(previous.date)}`;
  const text=signedWeight(change,unit);
  return text==='0'?`Same as ${shortDate(previous.date)}`:`${text} ${label} since ${shortDate(previous.date)}`;
}

/** The weigh-in recorded most recently before a date, leaving out the one being edited. */
export function previousWeighIn(weights:readonly Weight[],date:string,editingId?:string):Weight|undefined{
  let latest:Weight|undefined;
  for(const weight of weights){
    if(weight.deleted||weight.id===editingId||weight.date>=date)continue;
    if(!latest||weight.date>latest.date)latest=weight;
  }
  return latest;
}
