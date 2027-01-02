import type {Food,FoodSearchResult} from '../types';
import {barcodeValue} from './logFood';
import {serializePortions} from './portions';
import type {RecordEdit} from './recordEdit';

export function favouriteMutation(foods:Food[],candidate:FoodSearchResult):RecordEdit{
  const existing=findSavedFood(foods,candidate);
  if(existing){
    return {kind:'food',recordId:existing.id,expectedRevision:existing.revision,delete:false,data:{...existing,favourite:!existing.favourite},basedOn:existing};
  }
  return {kind:'food',recordId:crypto.randomUUID(),expectedRevision:0,delete:false,data:{...candidate,
    barcode:barcodeValue(candidate.code),portionsJson:serializePortions(candidate.portions??[]),
    servingGrams:100,favourite:true,ingredientsJson:'[]',cookedYieldGrams:null}};
}

/** The first live food for each barcode and for each name and source, kept with the library it was read from. */
type SavedFoodIndex={byBarcode:Map<string,Food>;byName:Map<string,Food>};
const indexes=new WeakMap<readonly Food[],SavedFoodIndex>();
const nameKey=(food:Pick<Food,'name'|'source'>)=>`${food.source}|${food.name.trim().toLowerCase()}`;

function indexOf(foods:readonly Food[]):SavedFoodIndex{
  const known=indexes.get(foods);
  if(known)return known;
  const index:SavedFoodIndex={byBarcode:new Map(),byName:new Map()};
  for(const food of foods){
    if(food.deleted)continue;
    const barcode=barcodeValue(food.barcode);
    if(barcode&&!index.byBarcode.has(barcode))index.byBarcode.set(barcode,food);
    const key=nameKey(food);
    if(!index.byName.has(key))index.byName.set(key,food);
  }
  indexes.set(foods,index);
  return index;
}

export function findSavedFood(foods:readonly Food[],candidate:Pick<FoodSearchResult,'name'|'source'|'code'>):Food|undefined{
  const {byBarcode,byName}=indexOf(foods);
  const barcode=barcodeValue(candidate.code);
  return (barcode?byBarcode.get(barcode):undefined)??byName.get(nameKey(candidate));
}

/** A response started before an acknowledged write cannot replace that newer record. */
export function mergeSavedFoods(incoming:Food[],current:Food[],responseRevision:number):Food[]{
  const merged=new Map(incoming.map(food=>[food.id,food]));
  for(const food of current){
    if(food.revision>responseRevision)merged.set(food.id,food);
  }
  return [...merged.values()];
}

export const savedFoodsCacheMaxAgeMs=300_000;

export type SavedFoodsCache={
  foods:Food[];
  revision:number;
  fetchedAt:number;
  /** Added after bootstrap-only snapshots could look authoritative. */
  loaded?:boolean;
};

export function isSavedFoodsCacheUsable(cache:SavedFoodsCache|undefined,currentFoodRevision:number,now=Date.now()):boolean{
  if(!cache)return false;
  const age=now-cache.fetchedAt;
  if(age<0||age>savedFoodsCacheMaxAgeMs||cache.revision!==currentFoodRevision)return false;
  // Older clients could persist an empty bootstrap placeholder at a non-zero
  // food revision. Force one server read before trusting that legacy record.
  if(cache.loaded!==true&&cache.foods.length===0&&currentFoodRevision>0)return false;
  return true;
}
