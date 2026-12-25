import {Check,CircleDashed,CircleHelp,Clock,Minus,TrendingDown,TrendingUp} from 'lucide-react';
import type {WeightContextCode} from '../types';
import {number} from '../lib/format';
import {weightContextRule} from '../lib/weightContext';
import './weigh-in-badges.css';

/** The change from the previous weigh-in as a direction badge. Direction is shown, never judged: up is not bad. */
export function WeighInChange({change,unit}:{change:number;unit:string}){
  const amount=number(Math.abs(change),1);
  if(amount==='0')return <span className="weigh-in-badge weigh-in-change is-flat"><Minus size={12} strokeWidth={2.5} aria-hidden="true"/>No change</span>;
  const up=change>0;
  const Icon=up?TrendingUp:TrendingDown;
  return <span className={`weigh-in-badge weigh-in-change ${up?'is-up':'is-down'}`}>
    <Icon size={12} strokeWidth={2.5} aria-hidden="true"/>
    <span className="weigh-in-change-amount">{`${up?'+':'−'}${amount} ${unit}`}</span>
    <span className="sr-only"> from the previous weigh-in</span>
  </span>;
}

/** A reading the outlier filter holds back until later weigh-ins confirm it. One with a saved reason shows that instead. */
export function WeighInOutsideTrend(){
  return <span className="weigh-in-badge weigh-in-context is-outside-trend">
    <CircleDashed size={12} strokeWidth={2.25} aria-hidden="true"/>
    <span className="weigh-in-context-label">Not in trend</span>
  </span>;
}

/** The note saved with a weigh-in: a passing factor, a genuine change, or an honest "unsure". */
export function WeighInContext({context,label}:{context:WeightContextCode|null|undefined;label:string}){
  const rule=weightContextRule(context);
  const kind=context==='unsure'?'is-unsure':rule?.temporary?'is-temporary':'is-genuine';
  const Icon=context==='unsure'?CircleHelp:rule?.temporary?Clock:Check;
  return <span className={`weigh-in-badge weigh-in-context ${kind}`} title={label}>
    <span className="sr-only">, noted as </span>
    <Icon size={12} strokeWidth={2.25} aria-hidden="true"/>
    <span className="weigh-in-context-label">{label}</span>
  </span>;
}
