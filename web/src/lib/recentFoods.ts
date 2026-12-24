import type {Entry,FoodLastPortion,FoodSearchResult} from '../types';
import {lineFromPer100,lineKey,type BasketLine} from './foodBasket';
import {rescaleNutrients} from './nutrients';
import {measureOf} from './portions';

/**
 * Recent and frequent foods for one-tap re-logging. Each food is represented
 * by its most recent entry, so re-logging repeats the last portion eaten.
 * Ranking favours foods eaten often in the last four weeks, eaten recently,
 * and usually eaten around the current time of day.
 */
export const RECENT_WINDOW_DAYS=28;
const TIME_AFFINITY_MINUTES=120;

export interface RecentFoodContext {
  /** Today in the profile time zone, YYYY-MM-DD. */
  date:string;
  /** Minutes since local midnight now. */
  minutes:number;
}

function dayNumber(date:string){
  return Math.floor(Date.parse(`${date}T00:00:00Z`)/86_400_000);
}

function minutesOf(time:string|null|undefined){
  if(!time)return null;
  const [hours,minutes]=time.split(':').map(Number);
  return Number.isFinite(hours)&&Number.isFinite(minutes)?hours*60+minutes:null;
}

function circularDistance(a:number,b:number){
  const difference=Math.abs(a-b)%1440;
  return Math.min(difference,1440-difference);
}

const newerFirst=(a:Entry,b:Entry)=>b.date.localeCompare(a.date)||(b.time??'').localeCompare(a.time??'');

export const isAiEstimateSource=(source:string)=>source.trim().toLowerCase().startsWith('ai ');

export function rankRecentFoods(entries:readonly Entry[],context:RecentFoodContext,limit=8):Entry[]{
  const today=dayNumber(context.date);
  const groups=new Map<string,Entry[]>();
  for(const entry of entries){
    if(entry.deleted||entry.date>context.date||!entry.name.trim()||isAiEstimateSource(entry.source))continue;
    const key=entry.name.trim().toLowerCase();
    const group=groups.get(key);
    if(group)group.push(entry);else groups.set(key,[entry]);
  }
  const ranked=[...groups.values()].map(group=>{
    group.sort(newerFirst);
    const latest=group[0];
    const inWindow=group.filter(entry=>today-dayNumber(entry.date)<RECENT_WINDOW_DAYS);
    const daysSince=Math.max(0,today-dayNumber(latest.date));
    const timed=inWindow.map(entry=>minutesOf(entry.time)).filter((minutes):minutes is number=>minutes!==null);
    const timeAffinity=timed.length?timed.filter(minutes=>circularDistance(minutes,context.minutes)<=TIME_AFFINITY_MINUTES).length/timed.length:0;
    return {latest,score:inWindow.length+3/(1+daysSince)+2*timeAffinity};
  });
  ranked.sort((a,b)=>b.score-a.score||newerFirst(a.latest,b.latest)||a.latest.name.localeCompare(b.latest.name));
  return ranked.slice(0,limit).map(item=>item.latest);
}

/** A batch line that repeats a logged entry's food and portion exactly. */
export function lineFromEntry(entry:Entry):BasketLine{
  return {
    key:`${lineKey(entry.name,entry.source)}_${crypto.randomUUID().slice(0,8)}`,
    name:entry.name,
    calories:entry.calories,
    protein:entry.protein,
    carbs:entry.carbs,
    fat:entry.fat,
    fiber:entry.fiber,
    source:entry.source,
    quantity:entry.quantity,
    unit:entry.unit,
    portionLabel:entry.portionLabel??null,
    portionGrams:entry.portionGrams??null,
    ...(entry.measure==='ml'?{measure:'ml' as const}:{}),
    portions:entry.portionLabel&&entry.portionGrams!=null?[{label:entry.portionLabel,grams:entry.portionGrams}]:[],
  };
}

/** Normalized food name matching `FoodRanking.NormalizeSearchText` on the API. */
const normalizeFoodName=(value:string)=>value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');

const isMeasurablePortion=(portion:{quantity:number;unit:'g'|'serving';portionGrams?:number|null})=>
  Number.isFinite(portion.quantity)&&portion.quantity>0
  &&(portion.unit==='g'||(portion.portionGrams!=null&&Number.isFinite(portion.portionGrams)&&portion.portionGrams>0));

/**
 * Builds a batch line from a search or saved food result, prefilled with the account's most recent
 * measurable serving choice for that food when it shares the same measure (`g` or `ml`).
 * Local diary entries (including unsynced offline ones) override `food.lastPortion`, while the
 * catalogue's per-100 nutrients remain authoritative and are rescaled in one step.
 */
export function lineForSearchResult(food:FoodSearchResult,entries:readonly Entry[]):BasketLine{
  return usualLine(food,entries).line;
}

/** The batch line a food's "+" adds, and whether its portion is the one logged last. */
export type UsualLine={line:BasketLine;logged:boolean};

export function usualLine(food:FoodSearchResult,entries:readonly Entry[]):UsualLine{
  const last=lastPortionOf(food,entries);
  return last?{line:lineAtPortion(food,last),logged:true}:{line:lineFromPer100(food),logged:false};
}

function lastPortionOf(food:FoodSearchResult,entries:readonly Entry[]):FoodLastPortion|null{
  const targetName=normalizeFoodName(food.name);
  if(!targetName)return null;
  const measure=measureOf(food);
  const local=entries
    .filter(entry=>
      !entry.deleted
      &&!isAiEstimateSource(entry.source)
      &&entry.source===food.source
      &&normalizeFoodName(entry.name)===targetName
      &&measureOf(entry)===measure
      &&isMeasurablePortion(entry))
    .sort((a,b)=>newerFirst(a,b)||(b.revision??0)-(a.revision??0))[0];
  if(local)return {quantity:local.quantity,unit:local.unit,portionLabel:local.portionLabel??null,portionGrams:local.portionGrams??null,measure:local.measure};
  return food.lastPortion&&measureOf(food.lastPortion)===measure&&isMeasurablePortion(food.lastPortion)?food.lastPortion:null;
}

/** Rescales the catalogue's per-100 nutrients to a portion in one step. */
function lineAtPortion(food:FoodSearchResult,last:FoodLastPortion):BasketLine{
  const per100:BasketLine={
    ...lineFromPer100(food),
    quantity:100,
    unit:'g',
    portionLabel:null,
    portionGrams:null,
    calories:food.calories,
    protein:food.protein,
    carbs:food.carbs,
    fat:food.fat,
    fiber:food.fiber,
  };
  if(last.unit==='g'){
    return rescaleNutrients(per100,{quantity:last.quantity,unit:'g',portionLabel:null,portionGrams:null});
  }
  const grams=last.portionGrams!;
  const label=last.portionLabel?.trim()||null;
  const matching=label?per100.portions.find(portion=>portion.label.toLocaleLowerCase()===label.toLocaleLowerCase()):undefined;
  if(matching&&Math.abs(matching.grams-grams)<0.01){
    return rescaleNutrients(per100,{quantity:last.quantity,unit:'serving',portionLabel:matching.label,portionGrams:matching.grams});
  }
  if(label&&!matching){
    return rescaleNutrients(per100,{quantity:last.quantity,unit:'serving',portionLabel:label,portionGrams:grams});
  }
  // Same label with a different weight would clash in the unit selector; keep the exact total amount.
  return rescaleNutrients(per100,{quantity:last.quantity*grams,unit:'g',portionLabel:null,portionGrams:null});
}
