import type {EnergyUnit,TodayNutritionView} from '../types';
import {displayEnergy,energyLabel} from '../lib/units';
import {useIntroProgress} from './ui/useIntroProgress';

const radius=49.5;
const circumference=2*Math.PI*radius;

/**
 * Today's calories against the target, with either the remaining or logged calories inside the
 * ring. Before anything is logged what is left is the whole target, so the caption calls it that.
 * On the first Dashboard of a launch the ring draws in while the centre figure counts toward its
 * value; the accessible name always carries the true numbers.
 *
 * With `drawn`, the arc and figure are on their way to a newer answer; the name already carries it.
 *
 * With `pending`, food that is about to be logged draws as a lighter arc after
 * the logged arc, and the centre reads what would be left or over afterwards.
 */
export function EnergyRing({total,target,drawn,energyUnit,intro,pending,view='current'}:{total:number;target:number|null|undefined;drawn?:{total:number;target:number|null};energyUnit:EnergyUnit;intro:boolean;pending?:number;view?:TodayNutritionView}){
  const progress=useIntroProgress(intro);
  const shownTotal=drawn?.total??total,shownTarget=drawn?.target??target;
  const ratio=shownTarget?Math.min(shownTotal/shownTarget,1):0;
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
  const shownRemaining=hasTarget?shownTarget!-shownTotal*progress:0;
  const shownAbs=displayEnergy(Math.abs(shownRemaining),energyUnit);
  const remainingOver=shownRemaining<0&&shownAbs!=='0';
  const over=pending!=null?!!target&&after>target:showRemaining&&remainingOver;
  const centre=pending!=null
    ?{value:target?displayEnergy(Math.abs(target-after),energyUnit):'—',caption:over?'over':'left'}
    :showRemaining
      // In Remaining view, the figure counts down from the target as the ring fills toward logged intake.
      ?{value:shownAbs,caption:`${unit} ${displayEnergy(total,energyUnit)==='0'?'target':remainingOver?'over':'left'}`}
      :{value:displayEnergy(shownTotal*progress,energyUnit),caption:`${unit} logged`};
  // A round line cap draws a zero-length arc as a dot, which would read as food already logged.
  const fillLength=ratio*progress*circumference;
  const pendingLength=pendingRatio*progress*circumference;
  const moving=progress<1||shownTotal!==total||shownTarget!==target;
  return <svg className={`energy-ring${moving?' energy-ring-intro':''}`} viewBox="0 0 120 120" role="img" aria-label={label}>
    <circle className="ring-track" cx="60" cy="60" r={radius}/>
    {pending!=null&&pendingLength>0&&<circle className="ring-pending" cx="60" cy="60" r={radius} strokeDasharray={`${pendingLength} ${circumference}`} strokeDashoffset={-fillLength} transform="rotate(-90 60 60)"/>}
    {fillLength>0&&<circle className="ring-fill" cx="60" cy="60" r={radius} strokeDasharray={`${fillLength} ${circumference}`} transform="rotate(-90 60 60)"/>}
    <text className={over?'ring-value ring-over':'ring-value'} x="60" y="58" textAnchor="middle">{centre.value}</text>
    <text className={over?'ring-label ring-over':'ring-label'} x="60" y="76" textAnchor="middle">{centre.caption}</text>
  </svg>;
}
