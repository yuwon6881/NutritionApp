import type {CoachingSettings,EnergyUnit,HeightUnit,UnitPreferences,WeightUnit} from '../types';
export type {EnergyUnit,HeightUnit,UnitPreferences,WeightUnit};
import {number} from './format';

export const defaultUnits:UnitPreferences={weight:'kg',energy:'kcal',height:'cm'};
const poundsPerKg=2.2046226218;
const kjPerKcal=4.184;

export function unitsFor(settings?:Pick<CoachingSettings,'weightUnit'|'energyUnit'|'heightUnit'>|null):UnitPreferences{
  return {
    weight:settings?.weightUnit==='lb'?'lb':'kg',
    energy:settings?.energyUnit==='kj'?'kj':'kcal',
    height:settings?.heightUnit==='ft-in'?'ft-in':'cm',
  };
}

export function weightLabel(unit:WeightUnit){return unit==='lb'?'lb':'kg';}
export function energyLabel(unit:EnergyUnit){return unit==='kj'?'kJ':'kcal';}
export function heightLabel(unit:HeightUnit){return unit==='ft-in'?'ft / in':'cm';}

export function weightValue(kg:number|null|undefined,unit:WeightUnit){
  return kg==null?null:kg*(unit==='lb'?poundsPerKg:1);
}
export function energyValue(kcal:number|null|undefined,unit:EnergyUnit){
  return kcal==null?null:kcal*(unit==='kj'?kjPerKcal:1);
}

function signed(value:number|null,digits:number){
  if(value==null)return '—';
  const magnitude=number(Math.abs(value),digits);
  return magnitude==='0'?magnitude:(value<0?'−':'+')+magnitude;
}
export function signedWeight(kg:number|null|undefined,unit:WeightUnit){
  return signed(weightValue(kg,unit),1);
}
export function signedEnergy(kcal:number|null|undefined,unit:EnergyUnit){
  return signed(energyValue(kcal,unit),0);
}

export function displayWeight(kg:number|null|undefined,unit:WeightUnit,digits=1){
  return number(weightValue(kg,unit),digits);
}
/** The signed change between two weights as they are shown, so it always agrees with the figures beside it. */
export function weightChange(fromKg:number,toKg:number,unit:WeightUnit){
  const shown=(kg:number)=>Number(displayWeight(kg,unit,1).replace(/,/g,''));
  return signed(shown(toKg)-shown(fromKg),1);
}
export function inputWeight(kg:number|null|undefined,unit:WeightUnit,digits=1){
  if(kg==null||!Number.isFinite(kg))return '';
  return (kg*(unit==='lb'?poundsPerKg:1)).toFixed(digits).replace(/\.0+$/,'').replace(/(\.\d*?)0+$/,'$1');
}
export function parseWeight(value:string,unit:WeightUnit){
  const parsed=Number(value);
  return Number.isFinite(parsed)?parsed/(unit==='lb'?poundsPerKg:1):NaN;
}

export function displayEnergy(kcal:number|null|undefined,unit:EnergyUnit,digits=0){
  return number(energyValue(kcal,unit),digits);
}
export function inputEnergy(kcal:number|null|undefined,unit:EnergyUnit,digits=0){
  if(kcal==null||!Number.isFinite(kcal))return '';
  return (kcal*(unit==='kj'?kjPerKcal:1)).toFixed(digits).replace(/\.0+$/,'').replace(/(\.\d*?)0+$/,'$1');
}
/**
 * Rescaling a portion multiplies by ratios such as 30.4/100, which leaves binary noise
 * (23.99999999999999 g). Inputs show at most `digits` decimals; the stored value keeps its
 * precision. A number, not a string, so a number input keeps a half-typed "1." intact.
 */
export function inputAmount(value:number|null|undefined,digits=2):number|''{
  if(value==null||!Number.isFinite(value))return '';
  return Number(value.toFixed(digits));
}
export function parseEnergy(value:string,unit:EnergyUnit){
  const parsed=Number(value);
  return Number.isFinite(parsed)?parsed/(unit==='kj'?kjPerKcal:1):NaN;
}

export function heightPartsFromCm(cm:number){
  // Round the inches first: rounding a remainder just under twelve would otherwise read "5 ft 12 in".
  const tenths=Math.round(cm/2.54*10);
  const feet=Math.floor(tenths/120);
  return {feet,inches:(tenths-feet*120)/10};
}
export function cmFromHeightParts(feetValue:string,inchesValue:string){
  const feet=Number(feetValue);const inches=Number(inchesValue);
  return Number.isFinite(feet)&&Number.isFinite(inches)?(feet*12+inches)*2.54:NaN;
}
export function displayHeight(cm:number|null|undefined,unit:HeightUnit){
  if(cm==null)return '—';
  if(unit==='cm')return `${number(cm,1)} cm`;
  const parts=heightPartsFromCm(cm);
  return `${parts.feet} ft ${number(parts.inches,1)} in`;
}
