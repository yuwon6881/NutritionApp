import {useEffect,useState} from 'react';
import type {NutritionStore} from '../useNutritionStore';
import {sharedDiaryCoordinator} from '../lib/diaryCoordinator';
import {projectedDayCalories} from '../lib/dayIntake';
import {calendarTarget} from '../lib/calendarProgress';
import {targetAwaitsCheckIn} from '../lib/checkIn';
import {dayEnergyPreview} from '../lib/dayEnergyPreview';
import {today} from '../lib/format';
import {displayEnergy,energyLabel,unitsFor} from '../lib/units';
import {EnergyRing} from './EnergyRing';

/** How the batch review's day would stand once its foods are logged. */
export function DayEnergyPreview({store,date,batchCalories}:{store:NutritionStore;date:string;batchCalories:number}){
  const state=store.state!;
  const energyUnit=unitsFor(state.settings).energy;
  const unit=energyLabel(energyUnit);
  // The dated cache can finish loading after the review opens; re-read it when it does.
  const [,refresh]=useState(0);
  useEffect(()=>sharedDiaryCoordinator.subscribe(updated=>{if(!updated||updated===date)refresh(value=>value+1);}),[date]);
  const current=today(state.profile?.timeZone);
  // Same rule as the diary summary: a due check-in may change this target, so none is shown until it is answered.
  const awaitsCheckIn=!!state.profile&&targetAwaitsCheckIn(state,date,current);
  const preview=dayEnergyPreview(projectedDayCalories(store.local,date),batchCalories,awaitsCheckIn?null:calendarTarget(state,date));
  const heading=date===current?'Today after logging':'This day after logging';
  const energy=(value:number)=>`${displayEnergy(value,energyUnit)} ${unit}`;
  // The batch total already heads the review, so this reads only as the day: its new total against
  // the target, and what was there before. The ring carries what is left or over.
  return <section className="day-energy-preview" aria-label="Day total after logging">
    <div className="day-energy-preview-figures">
      <p className="day-energy-preview-heading">{heading}</p>
      {preview.logged==null||preview.after==null
        ?<p className="day-energy-preview-note">Earlier entries for this day aren't on this device, so the day total is unknown.</p>
        :<>
          <p className="day-energy-preview-total">
            <strong>{energy(preview.after)}</strong>
            <span>{awaitsCheckIn?'Target appears after your check-in':preview.target==null?'No target set':`of ${energy(preview.target)} target`}</span>
          </p>
          <p className="day-energy-preview-detail"><span className="day-energy-swatch logged" aria-hidden="true"/>{energy(preview.logged)} already logged</p>
        </>}
    </div>
    {preview.logged!=null&&preview.target!=null&&<EnergyRing total={preview.logged} pending={preview.batch} target={preview.target} energyUnit={energyUnit} intro={false}/>}
  </section>;
}
