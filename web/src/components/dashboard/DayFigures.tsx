import type {EnergyUnit,TodayNutritionView} from '../../types';
import {displayEnergy} from '../../lib/units';

/**
 * The figures behind the ring, beside it at every width: the day's target, and whichever of logged and left the
 * ring does not show. A figure the ring already carries is not repeated, so before the first food one figure
 * stands alone. The ring speaks them all, so these are for the eye.
 */
export function DayFigures({total,target,drawn,energyUnit,view}:{total:number;target:number|null;drawn?:{total:number;target:number|null};energyUnit:EnergyUnit;view:TodayNutritionView}){
  if(target==null||target<=0)return null;
  // What each figure is called follows the answer at once; its number may still be on the way there.
  const shownTotal=drawn?.total??total,shownTarget=drawn?.target??target;
  const logged={name:'Logged',value:displayEnergy(shownTotal,energyUnit)};
  const goal={name:'Target',value:displayEnergy(shownTarget,energyUnit)};
  const left={name:total>target?'Over':'Left',value:displayEnergy(Math.abs(shownTarget-shownTotal),energyUnit)};
  const empty=displayEnergy(total,energyUnit)==='0';
  const stats=view==='remaining'
    // On an empty day the ring reads the target itself.
    ?empty?[logged]:[logged,goal]
    :empty?[goal]:[left,goal];
  return <dl className="day-figures" aria-hidden="true">
    {stats.map(({name,value})=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
  </dl>;
}
