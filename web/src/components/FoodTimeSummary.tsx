import type {Entry} from '../types';
import {dayIntake} from '../lib/weekNutrition';
import {displayEnergy,energyLabel,type EnergyUnit} from '../lib/units';
import {FoodMacroSummary} from './FoodMacroSummary';

/** Closes a sitting of two foods or more with its sum, in the same columns as the foods above it. */
export function FoodTimeSummary({entries,energyUnit}:{entries:Entry[];energyUnit:EnergyUnit}){
  const {intake}=dayIntake(entries,undefined);
  return <div className="food-time-summary" role="group" aria-label="Time group totals">
    <span className="food-time-summary-energy"><span>Total</span> <strong>{displayEnergy(intake.calories??0,energyUnit)} <small>{energyLabel(energyUnit)}</small></strong></span>
    <FoodMacroSummary protein={intake.protein} carbs={intake.carbs} fat={intake.fat} label="Total macros"/>
  </div>;
}
