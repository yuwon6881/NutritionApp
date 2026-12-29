import type {EnergyUnit} from '../../types';
import {displayEnergy,energyLabel} from '../../lib/units';

const DAY_NAMES=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

/** A budget that seven does not divide leaves some days a calorie higher; that is rounding, not a higher day. */
const ROUNDING=1;

/** The daily calories for one week, day by day, with how far a higher day stands above the week's average. */
export function DayTargets({values,average,energyUnit}:{values:readonly number[];average:number;energyUnit:EnergyUnit}){
  const unit=energyLabel(energyUnit);
  return <div className="weekly-chips-grid" role="list" aria-label="Daily calorie targets">
    {values.map((value,index)=>{
      const dayName=DAY_NAMES[index]??`Day ${index+1}`;
      const calories=displayEnergy(value,energyUnit);
      const above=value-average>ROUNDING?`+${displayEnergy(value-average,energyUnit)}`:null;
      return <div key={index} role="listitem" className={`weekly-day-chip ${above?'is-boosted':''}`} aria-label={`${dayName}: ${calories} ${unit}${above?`, ${above} ${unit}`:''}`}>
        <span className="weekly-day-name" aria-hidden="true">{dayName}</span>
        <strong className="weekly-day-val" aria-hidden="true">{calories}</strong>
        {above&&<span className="weekly-chip-badge" aria-hidden="true">{above}</span>}
      </div>;
    })}
  </div>;
}
