import type {Entry,FoodLastPortion,FoodSearchResult,Portion} from '../types';
import {lineFromPer100,lineKey,type BasketLine} from './foodBasket';
import {rescaleNutrients} from './nutrients';
import {measureOf,mergePortions,validPortion} from './portions';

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

/** Normalized food name matching `FoodRanking.NormalizeSearchText` on the API. */
const normalizeFoodName=(value:string)=>value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');

type NamedFood={name:string;source:string;measure?:Entry['measure']};

const foodKey=(food:NamedFood,name:string)=>`${food.source}|${measureOf(food)}|${name}`;

/** Every logged food's entries, newest first. Kept with the list it was read from, so a long library looks each food up once. */
const loggedFoods=new WeakMap<readonly Entry[],Map<string,Entry[]>>();

function loggedFoodsOf(entries:readonly Entry[]):Map<string,Entry[]>{
  const known=loggedFoods.get(entries);
  if(known)return known;
  const foods=new Map<string,Entry[]>();
  for(const entry of entries){
    if(entry.deleted||isAiEstimateSource(entry.source))continue;
    const name=normalizeFoodName(entry.name);
    if(!name)continue;
    const key=foodKey(entry,name);
    const same=foods.get(key);
    if(same)same.push(entry);else foods.set(key,[entry]);
  }
  for(const same of foods.values())same.sort((a,b)=>newerFirst(a,b)||(b.revision??0)-(a.revision??0));
  loggedFoods.set(entries,foods);
  return foods;
}

/** Entries of one food from one source, newest first; amounts are comparable only within one measure. */
function entriesOf(food:NamedFood,entries:readonly Entry[]):readonly Entry[]{
  const name=normalizeFoodName(food.name);
  return name?loggedFoodsOf(entries).get(foodKey(food,name))??[]:[];
}

/** The servings these entries were logged in, so a size someone added once is still offered after they log by weight. */
const servingsIn=(entries:readonly Entry[]):Portion[]=>mergePortions(entries.flatMap(entry=>{
  const portion=entry.unit==='serving'?validPortion({label:entry.portionLabel,grams:entry.portionGrams}):undefined;
  return portion?[portion]:[];
}));

/** An entry opened for editing, with every serving its food was logged in to choose from. */
export function entryForEditing(entry:Entry,entries:readonly Entry[]):Entry&{portions:Portion[]}{
  return {...entry,portions:servingsIn([entry,...entriesOf(entry,entries)])};
}

/** A batch line that repeats a logged entry's food and portion exactly, offering the food's earlier servings too. */
export function lineFromEntry(entry:Entry,entries:readonly Entry[]=[]):BasketLine{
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
    portions:servingsIn([entry,...entriesOf(entry,entries)]),
  };
}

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
  const eaten=entriesOf(food,entries);
  const last=lastPortionOf(food,eaten);
  const line=last?lineAtPortion(food,last):lineFromPer100(food);
  // The food's own servings keep their labels; earlier ones of the person's follow them.
  return {line:{...line,portions:mergePortions(line.portions,servingsIn(eaten))},logged:last!==null};
}

function lastPortionOf(food:FoodSearchResult,eaten:readonly Entry[]):FoodLastPortion|null{
  const local=eaten.find(isMeasurablePortion);
  if(local)return {quantity:local.quantity,unit:local.unit,portionLabel:local.portionLabel??null,portionGrams:local.portionGrams??null,measure:local.measure};
  return food.lastPortion&&measureOf(food.lastPortion)===measureOf(food)&&isMeasurablePortion(food.lastPortion)?food.lastPortion:null;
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
  const own=validPortion({label:last.portionLabel,grams});
  if(own){
    const declared=per100.portions.find(portion=>portion.label.toLocaleLowerCase()===own.label.toLocaleLowerCase()&&Math.abs(portion.grams-own.grams)<0.01);
    const portion=declared??own;
    // The serving eaten last keeps its label and weight, even where the food now declares another under that name.
    return {...rescaleNutrients(per100,{quantity:last.quantity,unit:'serving',portionLabel:portion.label,portionGrams:portion.grams}),portions:declared?per100.portions:mergePortions([own],per100.portions)};
  }
  // A serving without a usable name is repeated by its total amount.
  return rescaleNutrients(per100,{quantity:last.quantity*grams,unit:'g',portionLabel:null,portionGrams:null});
}
