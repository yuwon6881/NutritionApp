import type {AiEstimate,Entry,Food,FoodSearchResult} from '../types';
import {blankNutrients} from '../types';
import {isAiEstimateSource} from './recentFoods';
import {measureOf,mergePortions,parsePortions,serializePortions,validPortion} from './portions';
import type {FoodDraft} from '../components/FoodEditor';

export function isRecipe(food:Food):boolean{
  if(!food.ingredientsJson||food.ingredientsJson==='[]')return false;
  try{
    const parsed=JSON.parse(food.ingredientsJson);
    return Array.isArray(parsed)&&parsed.length>0;
  }catch{
    return false;
  }
}

/** Only real 8–14 digit product codes count as barcodes. */
export function barcodeValue(code:string|null|undefined):string|null{
  const normalized=code?.trim()??'';
  return /^[0-9]{8,14}$/.test(normalized)?normalized:null;
}

export function foodToSearchResult(food:Food):FoodSearchResult{
  return {
    name:food.name,
    calories:food.calories,
    protein:food.protein,
    fat:food.fat,
    carbs:food.carbs,
    fiber:food.fiber,
    source:isAiEstimateSource(food.source)?`Saved food / ${food.source}`:food.source,
    servingGrams:food.servingGrams||100,
    portions:parsePortions(food.portionsJson),
    code:barcodeValue(food.barcode),
    basis:'per100g',
    ...(food.measure==='ml'?{measure:'ml' as const}:{}),
  };
}

export function parseAiEstimate(resultJson:string):AiEstimate{
  let estimate:AiEstimate;
  try{estimate=JSON.parse(resultJson) as AiEstimate;}catch{throw new Error('AI returned an invalid estimate. Try again.');}
  if(!Array.isArray(estimate.foods))throw new Error('AI returned an invalid estimate. Try again.');
  return {...estimate,foods:estimate.foods.map(food=>food.portionLabel&&food.portionLabel.trim().length>24
    ? {...food,portionLabel:'serving',notes:[food.notes,food.portionLabel].filter(Boolean).join(' ').slice(0,1000)}
    : food)};
}

/**
 * A nutrition-label reading becomes a per-100 g custom food draft when the
 * declared serving weight is known; otherwise it becomes one serving, keeping the
 * name the label gives it. Nothing is invented: unknown nutrients stay null and no
 * serving weight is guessed.
 */
export function labelFoodDraft(food:AiEstimate['foods'][number],barcode:string):Partial<Entry&Food>{
  const declaredGrams=food.unit==='g'
    ?food.quantity
    :(food.portionGrams!=null?food.quantity*food.portionGrams:null);
  const known=declaredGrams!=null&&Number.isFinite(declaredGrams)&&declaredGrams>0;
  const ratio=known?100/declaredGrams:food.quantity>0?1/food.quantity:1;
  const portion=known&&food.unit==='serving'?validPortion({label:food.portionLabel,grams:food.portionGrams}):undefined;
  return {
    ...blankNutrients,
    name:food.name,
    source:'AI label estimate',
    quantity:known?100:1,
    unit:known?'g':'serving',
    portionLabel:known?portion?.label??null:food.portionLabel?.trim()||null,
    portionGrams:portion?.grams??null,
    calories:food.calories*ratio,
    protein:food.protein==null?null:food.protein*ratio,
    carbs:food.carbs==null?null:food.carbs*ratio,
    fat:food.fat==null?null:food.fat*ratio,
    fiber:food.fiber==null?null:food.fiber*ratio,
    portionsJson:serializePortions(portion?[portion]:[]),
    barcode,
  };
}

/** Pre-fills a manual entry draft from an AI nutrition label estimate for user review. */
export function labelManualEntryDraft(food:AiEstimate['foods'][number],time?:string|null):Partial<Entry&Food>{
  const portion=validPortion({label:food.portionLabel,grams:food.portionGrams});
  return {
    ...blankNutrients,
    name:food.name||'',
    calories:food.calories,
    protein:food.protein??null,
    carbs:food.carbs??null,
    fat:food.fat??null,
    fiber:food.fiber??null,
    quantity:(typeof food.quantity==='number'&&food.quantity>0)?food.quantity:1,
    unit:food.unit==='g'?'g':'serving',
    portionLabel:food.portionLabel??null,
    portionGrams:food.portionGrams??null,
    portionsJson:serializePortions(portion?[portion]:[]),
    source:'AI label estimate',
    time:time??null,
  };
}

const amountPhrase=(data:{measure?:'g'|'ml'})=>measureOf(data)==='ml'?'volume in millilitres':'weight in grams';

/** A barcode food is stored per 100 g (or per 100 ml); the entered serving must state its amount. */
export function barcodeFoodPer100(data:FoodDraft,barcode:string):FoodDraft{
  if(data.unit==='serving'&&(!data.portionLabel||data.portionGrams==null))
    throw new Error(`Enter the serving label and ${amountPhrase(data)} before saving this barcode food.`);
  const grams=data.unit==='g'
    ?data.quantity
    :(data.portionGrams!=null&&data.quantity>0?data.quantity*data.portionGrams:null);
  if(grams==null||!Number.isFinite(grams)||grams<=0)
    throw new Error(`Enter the serving ${amountPhrase(data)} before saving this barcode food.`);
  const ratio=100/grams;
  const own=data.unit==='serving'?validPortion({label:data.portionLabel,grams:data.portionGrams}):undefined;
  const portions=serializePortions(mergePortions(own?[own]:[],parsePortions(data.portionsJson)));
  return {
    ...data,
    calories:data.calories*ratio,
    protein:data.protein==null?null:data.protein*ratio,
    carbs:data.carbs==null?null:data.carbs*ratio,
    fat:data.fat==null?null:data.fat*ratio,
    fiber:data.fiber==null?null:data.fiber*ratio,
    quantity:100,
    unit:'g',
    portionLabel:null,
    portionGrams:null,
    portionsJson:portions,
    barcode,
  };
}

/** The barcode food just saved per 100, as the search result its portion review opens with. */
export function savedBarcodeResult(food:FoodDraft,barcode:string):FoodSearchResult{
  return {
    name:food.name,
    calories:food.calories,
    protein:food.protein,
    fat:food.fat,
    carbs:food.carbs,
    fiber:food.fiber,
    source:food.source,
    servingGrams:100,
    portions:parsePortions(food.portionsJson),
    code:food.barcode??barcode,
    basis:'per100g',
    ...(food.measure==='ml'?{measure:'ml' as const}:{}),
  };
}
