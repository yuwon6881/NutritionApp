import {useState} from 'react';
import {ChevronDown} from 'lucide-react';
import type {CoachResult,UnitPreferences} from '../../types';
import {displayEnergy,energyLabel} from '../../lib/units';
import {DayTargets} from './DayTargets';
import {getWeeklyScheduleSubtitle} from './WeeklyScheduleReview';
import {allDaysEqual} from '../../lib/coachPlanHelpers';
import {Button} from '../ui/Button';

export function TargetWeeklySummary({result,units}:{result:CoachResult;units:UnitPreferences}){
  const [showEachDay,setShowEachDay]=useState(false);
  const daily=result.dailyCalories;
  if(daily?.length!==7)return null;

  const equal=allDaysEqual(daily);
  const avg=Math.round((result.weeklyCalories??daily.reduce((t,c)=>t+c,0))/7);

  const chips=<DayTargets values={daily} average={avg} energyUnit={units.energy}/>;

  return (
    <div className="target-weekly-summary">
      <div className="target-weekly-header">
        <div>
          <p>Weekly budget</p>
          <strong>{displayEnergy(result.weeklyCalories,units.energy)} <span className="unit">{energyLabel(units.energy)}</span></strong>
        </div>
        {!equal&&<span className="target-weekly-badge">{getWeeklyScheduleSubtitle(daily)}</span>}
        {equal&&(
          <Button
            variant="tertiary"
            size="sm"
            className="target-weekly-toggle"
            aria-expanded={showEachDay}
            onClick={()=>setShowEachDay(v=>!v)}
          >
            <span>{showEachDay?'Hide each day':'Show each day'}</span>
            <ChevronDown size={15} className="disclosure-chevron" aria-hidden="true"/>
          </Button>
        )}
      </div>
      {equal?(
        <>
          <p className="target-weekly-equal-val">
            {displayEnergy(daily[0],units.energy)} {energyLabel(units.energy)} every day
          </p>
          {showEachDay&&chips}
        </>
      ):(
        chips
      )}
    </div>
  );
}
