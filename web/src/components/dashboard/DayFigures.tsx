import type {EnergyUnit,TodayNutritionView} from '../../types';
import {displayEnergy} from '../../lib/units';

/**
 * The same figures as one line inside the ring, where the macros stand beside it: what is logged against the
 * target, or the target alone once the ring reads what is logged.
 */
export function ringNote(total:number,target:number|null,energyUnit:EnergyUnit,view:TodayNutritionView):string|null{
  if(target==null||target<=0)return null;
  const logged=displayEnergy(total,energyUnit),goal=displayEnergy(target,energyUnit);
  if(view==='current')return `of ${goal}`;
  // On an empty day the ring reads the target itself.
  return logged==='0'?'0 logged':`${logged} / ${goal}`;
}

/**
 * The figures behind the ring, beside it where the macros stand in columns under both: the day's target, and whichever of logged and left the ring does not
 * show. A figure the ring already carries is not repeated, so before the first food one figure stands alone.
 * The ring speaks them all, so these are for the eye.
 */
export function DayFigures({total,target,energyUnit,view}:{total:number;target:number|null;energyUnit:EnergyUnit;view:TodayNutritionView}){
  if(target==null||target<=0)return null;
  const logged={name:'Logged',value:displayEnergy(total,energyUnit)};
  const goal={name:'Target',value:displayEnergy(target,energyUnit)};
  const left={name:total>target?'Over':'Left',value:displayEnergy(Math.abs(target-total),energyUnit)};
  const empty=logged.value==='0';
  const stats=view==='remaining'
    // On an empty day the ring reads the target itself.
    ?empty?[logged]:[logged,goal]
    :empty?[goal]:[left,goal];
  return <dl className="day-figures" aria-hidden="true">
    {stats.map(({name,value})=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
  </dl>;
}
