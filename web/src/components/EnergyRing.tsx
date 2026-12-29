import type {EnergyUnit,TodayNutritionView} from '../types';
import {displayEnergy,energyLabel} from '../lib/units';
import {useIntroProgress} from './ui/useIntroProgress';

const circumference=301.59;

/**
 * Today's calories against the target, with either the remaining or logged calories inside the
 * ring. Before anything is logged what is left is the whole target, so the caption calls it that.
 * On the first Dashboard of a launch the ring draws in while the centre figure counts toward its
 * value; the accessible name always carries the true numbers.
 *
 * `note` adds a small line under the caption: what the figure is measured against.
 *
 * With `pending`, food that is about to be logged draws as a lighter arc after
 * the logged arc, and the centre reads what would be left or over afterwards.
 */
export function EnergyRing({total,target,energyUnit,intro,pending,view='current',note}:{total:number;target:number|null|undefined;energyUnit:EnergyUnit;intro:boolean;pending?:number;view?:TodayNutritionView;note?:string|null}){
  const progress=useIntroProgress(intro);
  const ratio=target?Math.min(total/target,1):0;
  const after=total+(pending??0);
  const pendingRatio=target?Math.min(after/target,1)-ratio:0;
  const unit=energyLabel(energyUnit);
  const hasTarget=target!=null&&target>0;
  const showRemaining=pending==null&&view==='remaining'&&hasTarget;
  const trueDiff=hasTarget?target-total:0;
  const trueAbs=displayEnergy(Math.abs(trueDiff),energyUnit);
  const trueOver=trueDiff<0&&trueAbs!=='0';
  const label=pending!=null
    ?target
      ?`${displayEnergy(after,energyUnit)} of ${displayEnergy(target,energyUnit)} ${unit} after logging, including ${displayEnergy(pending,energyUnit)} ${unit} from this batch`
      :`${displayEnergy(after,energyUnit)} ${unit} after logging`
    :showRemaining
      ?`${trueAbs} ${unit} ${trueOver?'over':'left'}, ${displayEnergy(total,energyUnit)} of ${displayEnergy(target,energyUnit)} ${unit} logged`
      :target
        ?`${displayEnergy(total,energyUnit)} of ${displayEnergy(target,energyUnit)} ${unit} logged`
        :`${displayEnergy(total,energyUnit)} ${unit} logged`;
  const shownRemaining=hasTarget?target-total*progress:0;
  const shownAbs=displayEnergy(Math.abs(shownRemaining),energyUnit);
  const remainingOver=shownRemaining<0&&shownAbs!=='0';
  const over=pending!=null?!!target&&after>target:showRemaining&&remainingOver;
  const centre=pending!=null
    ?{value:target?displayEnergy(Math.abs(target-after),energyUnit):'—',caption:over?'over':'left'}
    :showRemaining
      // In Remaining view, the figure counts down from the target as the ring fills toward logged intake.
      ?{value:shownAbs,caption:`${unit} ${displayEnergy(total,energyUnit)==='0'?'target':remainingOver?'over':'left'}`}
      :{value:displayEnergy(total*progress,energyUnit),caption:`${unit} logged`};
  // A round line cap draws a zero-length arc as a dot, which would read as food already logged.
  const fillLength=ratio*progress*circumference;
  const pendingLength=pendingRatio*progress*circumference;
  return <svg className={`energy-ring${progress<1?' energy-ring-intro':''}`} viewBox="0 0 120 120" role="img" aria-label={label}>
    <circle className="ring-track" cx="60" cy="60" r="48"/>
    {pending!=null&&pendingLength>0&&<circle className="ring-pending" cx="60" cy="60" r="48" strokeDasharray={`${pendingLength} ${circumference}`} strokeDashoffset={-fillLength} transform="rotate(-90 60 60)"/>}
    {fillLength>0&&<circle className="ring-fill" cx="60" cy="60" r="48" strokeDasharray={`${fillLength} ${circumference}`} transform="rotate(-90 60 60)"/>}
    <text className={over?'ring-value ring-over':'ring-value'} x="60" y="58" textAnchor="middle">{centre.value}</text>
    <text className={over?'ring-label ring-over':'ring-label'} x="60" y="76" textAnchor="middle">{centre.caption}</text>
    {note&&<text className="ring-note" x="60" y="88" textAnchor="middle">{note}</text>}
  </svg>;
}
