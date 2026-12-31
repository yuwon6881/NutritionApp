import type {EnergyUnit,TodayNutritionView} from '../../types';
import {displayEnergy} from '../../lib/units';

/**
 * The figures behind the ring, beside it at every width: the day's target, and whichever of logged and left the
 * ring does not show. A figure the ring already carries is not repeated, so before the first food one figure
 * stands alone. The ring speaks them all, so these are for the eye. `alone`, with the ring taken up by something else,
 * they hold every figure it would have shown and are spoken themselves.
 */
export function DayFigures({total,target,drawn,energyUnit,view,alone=false}:{total:number;target:number|null;drawn?:{total:number;target:number|null};energyUnit:EnergyUnit;view:TodayNutritionView;alone?:boolean}){
  const known=target!=null&&target>0;
  if(!known&&!alone)return null;
  // What each figure is called follows the answer at once; its number may still be on the way there.
  const shownTotal=drawn?.total??total,shownTarget=drawn?.target??target??0;
  const logged={name:'Logged',value:displayEnergy(shownTotal,energyUnit)};
  const goal={name:'Target',value:displayEnergy(shownTarget,energyUnit)};
  const left={name:total>(target??0)?'Over':'Left',value:displayEnergy(Math.abs(shownTarget-shownTotal),energyUnit)};
  const empty=displayEnergy(total,energyUnit)==='0';
  const stats=alone
    ?!known?[logged]:[view==='remaining'&&!empty?left:logged,goal]
    :view==='remaining'
    // On an empty day the ring reads the target itself.
    ?empty?[logged]:[logged,goal]
    :empty?[goal]:[left,goal];
  return <dl className="day-figures" aria-hidden={alone?undefined:true}>
    {stats.map(({name,value})=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
  </dl>;
}
