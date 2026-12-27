import type {WeightContextCode} from '../types';
import {number} from '../lib/format';
import {weightContextLabel,weightContextShortLabel} from '../lib/weightContext';
import './weigh-in-badges.css';

/** The change from the previous weigh-in. Direction is shown, never judged: up is not bad. */
export function WeighInChange({change,unit}:{change:number;unit:string}){
  const amount=number(Math.abs(change),1);
  if(amount==='0')return <span className="weigh-in-change is-flat">No change</span>;
  return <span className="weigh-in-change">{`${change>0?'+':'−'}${amount} ${unit}`}<span className="sr-only"> from the previous weigh-in</span></span>;
}

/** A reading the outlier filter holds back until later weigh-ins confirm it. One with a saved reason shows that instead. */
export function WeighInOutsideTrend(){
  return <span className="weigh-in-context">Not in trend</span>;
}

/** The note saved with a weigh-in, in its short form; the row's menu names it in full. */
export function WeighInContext({context}:{context:WeightContextCode}){
  return <span className="weigh-in-context" title={weightContextLabel(context)}><span className="sr-only">, noted as </span>{weightContextShortLabel(context)}</span>;
}
