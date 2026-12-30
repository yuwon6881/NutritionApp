import {useEffect,useState,type CSSProperties} from 'react';
import type {NutritionStore} from '../useNutritionStore';
import {sharedDiaryCoordinator} from '../lib/diaryCoordinator';
import {projectedDayCalories} from '../lib/dayIntake';
import {calendarTarget} from '../lib/calendarProgress';
import {targetAwaitsCheckIn} from '../lib/checkIn';
import {dayEnergyPreview} from '../lib/dayEnergyPreview';
import {today} from '../lib/format';
import {displayEnergy,energyLabel,energyValue,unitsFor} from '../lib/units';
import {EnergyRing} from './EnergyRing';

/** How a day would stand with these calories added to what is on this device for it. */
function useDayPreview(store:NutritionStore,date:string,calories:number){
  const state=store.state!;
  // The dated cache can finish loading after the review opens; re-read it when it does.
  const [,refresh]=useState(0);
  useEffect(()=>sharedDiaryCoordinator.subscribe(updated=>{if(!updated||updated===date)refresh(value=>value+1);}),[date]);
  const current=today(state.profile?.timeZone);
  // Same rule as the diary summary: a due check-in may change this target, so none is shown until it is answered.
  const awaitsCheckIn=!!state.profile&&targetAwaitsCheckIn(state,date,current);
  const preview=dayEnergyPreview(projectedDayCalories(store.local,date),calories,awaitsCheckIn?null:calendarTarget(state,date));
  return {preview,awaitsCheckIn,current,energyUnit:unitsFor(state.settings).energy};
}

/** The same under a number being typed: the day's bar growing by it, and what that leaves. Nothing is shown for a day or target that is not known. */
export function DayEnergyLine({store,date,calories}:{store:NutritionStore;date:string;calories:number}){
  const {preview,energyUnit}=useDayPreview(store,date,calories);
  if(preview.left==null)return null;
  // Judged in the unit that is shown, so what rounds to nothing left is never called over or left.
  const left=energyValue(preview.left,energyUnit)!;
  const on=Math.abs(left)<.5;
  return <p className="day-energy-line">
    <span className="day-energy-bar" aria-hidden="true">
      <i style={{'--share':preview.loggedShare} as CSSProperties}/>
      <i className="adding" style={{'--share':preview.batchShare} as CSSProperties}/>
    </span>
    <span className={!on&&left<0?'is-over':undefined}>{on?'On target':`${displayEnergy(Math.abs(preview.left),energyUnit)} ${energyLabel(energyUnit)} ${left<0?'over':'left'}`}</span>
  </p>;
}

/** How the batch review's day would stand once its foods are logged. */
export function DayEnergyPreview({store,date,batchCalories}:{store:NutritionStore;date:string;batchCalories:number}){
  const {preview,awaitsCheckIn,current,energyUnit}=useDayPreview(store,date,batchCalories);
  const unit=energyLabel(energyUnit);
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
