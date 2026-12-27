import type {EnergyUnit,TodayNutritionView} from '../../types';
import {displayEnergy} from '../../lib/units';

/**
 * The figures behind the ring: the day's target, and beside it whichever of logged and left the ring does not
 * show. A figure the ring already carries is not repeated. The ring speaks them all, so these are for the eye.
 */
export function DayFigures({total,target,energyUnit,view,logged}:{total:number;target:number|null;energyUnit:EnergyUnit;view:TodayNutritionView;logged:boolean}){
  if(target==null||target<=0)return null;
  const goal={name:'Target',value:displayEnergy(target,energyUnit)};
  const left={name:total>target?'Over':'Left',value:displayEnergy(Math.abs(target-total),energyUnit)};
  const stats=view==='remaining'
    // With nothing logged the ring reads the target itself.
    ?logged?[{name:'Logged',value:displayEnergy(total,energyUnit)},goal]:[]
    :left.value===goal.value?[goal]:[left,goal];
  return <dl className="day-figures" aria-hidden="true">
    {stats.map(({name,value})=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    {!stats.length&&<div className="day-figures-note">Nothing logged yet</div>}
  </dl>;
}
