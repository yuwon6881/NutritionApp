import type {Entry,Food,Mutation,UnitPreferences,Weight,WeightContextCode} from '../types';
import {longDate,number} from './format';
import type {ConflictRetry} from './mutationConflicts';
import {measureOf,parsePortions} from './portions';
import {displayEnergy,displayWeight,energyLabel,weightLabel} from './units';
import {weightContextLabel} from './weightContext';

/** Both versions of a conflicted edit in words, and what applying the user's own one would send. */
export interface ConflictReview {
  mine:string;
  saved:string;
  /** Another saved weigh-in that applying the edit would also replace. */
  replaces?:string;
  /** Pinned to exactly the revisions described here, so a later change is refused and reviewed again. */
  retry?:ConflictRetry;
  /** Why the edit can only be discarded. */
  blocked?:string;
}

interface WeighInData {date:string;kg:number;context?:WeightContextCode|null;sourceDate?:string;destinationId?:string;destinationRevision?:number}

const savedFoodLimit=1000;
const removedElsewhere=(record:string)=>`This ${record} on another device, so there is no saved version to apply your edit to.`;
const joined=(parts:(string|null|undefined|false)[])=>parts.filter(Boolean).join(' · ');

function nutrients(food:Partial<Food|Entry>):(string|null)[]{
  return (['protein','carbs','fat','fiber'] as const).map(key=>food[key]!=null?`${number(food[key],1)} g ${key}`:null);
}

function describeEntry(entry:Partial<Entry>,units:UnitPreferences):string{
  return joined([
    entry.name,entry.date&&longDate(entry.date),entry.time,
    entry.quantity!=null&&`${number(entry.quantity,3)} ${entry.unit==='g'?(entry.measure??'g'):(entry.portionLabel??'serving')}`,
    entry.calories!=null&&`${displayEnergy(entry.calories,units.energy)} ${energyLabel(units.energy)}`,
    ...nutrients(entry),
  ]);
}

export function reviewEntry(op:Mutation,saved:Entry|null,units:UnitPreferences):ConflictReview{
  const mine=describeEntry(op.data as Partial<Entry>,units);
  if(!saved)return {mine,saved:'Deleted',blocked:removedElsewhere('entry was deleted')};
  return {mine,saved:describeEntry(saved,units),retry:{kind:'entry',recordId:op.recordId,expectedRevision:saved.revision,data:op.data}};
}

/** Details beyond the nutrition figures. A field an older edit does not carry stays as saved, so it is not a difference. */
function foodDetails(food:Partial<Food>):(string|undefined)[]{
  const servings=parsePortions(food.portionsJson).map(portion=>`${portion.label} ${number(portion.grams,1)} ${measureOf(food)}`);
  return [
    food.portionsJson===undefined?undefined:servings.join(', ')||'No servings',
    food.barcode===undefined?undefined:food.barcode?.trim()?`Barcode ${food.barcode.trim()}`:'No barcode',
    food.favourite===undefined?undefined:food.favourite?'Favourite':'Not a favourite',
  ];
}

/** Names the details only where the two versions differ, so a changed barcode or star is not lost among equal ones. */
function describeFood(food:Partial<Food>,units:UnitPreferences,other?:Partial<Food>):string{
  const compared=other&&foodDetails(other);
  return joined([
    food.name,
    food.calories!=null&&`${displayEnergy(food.calories,units.energy)} ${energyLabel(units.energy)} / 100 ${measureOf(food)}`,
    ...nutrients(food),
    ...foodDetails(food).filter((detail,index)=>detail&&compared?.[index]&&detail!==compared[index]),
  ]);
}

export function reviewFood(op:Mutation,library:readonly Food[],units:UnitPreferences):ConflictReview{
  const edit=op.data as Partial<Food>,barcode=edit.barcode?.trim();
  const saved=library.find(food=>food.id===op.recordId);
  const holder=barcode?library.find(food=>food.id!==op.recordId&&food.barcode===barcode):undefined;
  const mine=describeFood(edit,units,saved);
  // The server refuses a second food with the same barcode, so applying the edit would only return it here.
  if(holder)return {mine,saved:saved?describeFood(saved,units,edit):describeFood(holder,units),blocked:`“${holder.name}” already uses this barcode.`};
  const retry=(expectedRevision:number):ConflictRetry=>({kind:'food',recordId:op.recordId,expectedRevision,data:op.data});
  if(saved)return {mine,saved:describeFood(saved,units,edit),retry:retry(saved.revision)};
  if(op.expectedRevision>0)return {mine,saved:'Deleted',blocked:removedElsewhere('food was deleted')};
  if(library.length>=savedFoodLimit)return {mine,saved:'Not saved yet',blocked:`Your library already holds ${number(savedFoodLimit)} foods. Delete one before adding this food again.`};
  return {mine,saved:'Not saved yet',retry:retry(0)};
}

function describeWeighIn(weight:Pick<WeighInData,'date'|'kg'|'context'>,units:UnitPreferences):string{
  return joined([`${displayWeight(weight.kg,units.weight,2)} ${weightLabel(units.weight)}`,longDate(weight.date),weightContextLabel(weight.context)]);
}

/**
 * A date holds one weigh-in, so an edit is compared with whatever its date holds now. A date change also needs the
 * weigh-in it moves, still on the date it was moved from.
 */
export function reviewWeighIn(op:Mutation,weights:readonly Weight[],units:UnitPreferences):ConflictReview{
  const {sourceDate,destinationId:_id,destinationRevision:_revision,...values}=op.data as WeighInData;
  const mine=joined([describeWeighIn(values,units),sourceDate&&sourceDate!==values.date&&`moved from ${longDate(sourceDate)}`]);
  const onDate=weights.find(weight=>weight.date===values.date);
  const moving=weights.find(weight=>weight.id===op.recordId&&weight.date!==values.date);
  if(moving)return {mine,saved:describeWeighIn(moving,units),replaces:onDate&&describeWeighIn(onDate,units),
    retry:{kind:'weight_move',recordId:moving.id,expectedRevision:moving.revision,
      data:{...values,sourceDate:moving.date,destinationId:onDate?.id,destinationRevision:onDate?.revision}}};
  if(onDate)return {mine,saved:describeWeighIn(onDate,units),retry:{kind:'weight',recordId:onDate.id,expectedRevision:onDate.revision,data:values}};
  const saved=`No weigh-in on ${longDate(values.date)}`;
  if(op.expectedRevision>0)return {mine,saved,blocked:removedElsewhere('weigh-in was moved or deleted')};
  return {mine,saved,retry:{kind:'weight',recordId:op.recordId,expectedRevision:0,data:values}};
}

const recordNames:Partial<Record<Mutation['kind'],string>>={entry:'entry',food:'food',weight:'weigh-in',weight_move:'weigh-in'};

/** Whether review sets the edit beside a saved record. Profile, settings and day changes can only be discarded. */
export const hasComparison=(op:Mutation)=>!op.delete&&op.kind in recordNames;

/** A deletion was confirmed for the values shown then, so newer ones have to be seen before it is asked for again. */
export function discardPrompt(op:Mutation):string{
  const record=op.delete&&recordNames[op.kind];
  return record
    ?`This deletion was not sent because the ${record} changed on another device. Keep the saved version, then delete it again if you still want to.`
    :'Discard this unsent edit?';
}
