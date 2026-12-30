import type {Nutrients,Portion} from '../types';
import {number} from './format';
import {scaleNutrients,type NutrientValues} from './nutrients';
import {measureOf,mergePortions,resolveGrams,validPortion,type PortionBasis} from './portions';
import {inputAmount} from './units';

/**
 * The amount of a food while it is being chosen. Its nutrients are always worked out from the amount they were
 * last known for (`known`), never from the figure before, so clearing a field or typing a serving's weight digit
 * by digit cannot drift, and an amount taken back returns exactly what was there.
 */
export type AmountDraft=Nutrients&PortionBasis;
export type AmountBasis=Pick<AmountDraft,'quantity'|'unit'|'portionLabel'|'portionGrams'>;
type Known=AmountBasis&NutrientValues;

export interface FoodAmount<T extends AmountDraft>{
  draft:T;
  /** What the nutrients were read or entered for. */
  known:Known;
  /** The last usable amount, which the draft's nutrients belong to; the one on screen may be half typed. */
  at:AmountBasis;
  /** Servings the food can be counted in, besides one being named right now. */
  servings:Portion[];
  /** The serving in use when it was chosen: naming a hand-entered one anew replaces it in the list. */
  chosen:string|null;
}

const positive=(value:number)=>Number.isFinite(value)&&value>0;
const sameLabel=(one:string|null|undefined,other:string|null|undefined)=>(one??'').trim().toLocaleLowerCase()===(other??'').trim().toLocaleLowerCase();
export const basisOf=({quantity,unit,portionLabel,portionGrams}:AmountBasis):AmountBasis=>({quantity,unit,portionLabel,portionGrams});
const knownAt=({calories,protein,carbs,fat,fiber}:NutrientValues,basis:AmountBasis):Known=>({calories,protein,carbs,fat,fiber,...basisOf(basis)});

export function startAmount<T extends AmountDraft>(draft:T,servings:Portion[]):FoodAmount<T>{
  return {draft,known:knownAt(draft,draft),at:basisOf(draft),servings,chosen:draft.portionLabel};
}

/** How many times the known amount another one is; null when the two cannot be compared. */
function ratio(known:Known,next:AmountBasis):number|null{
  if(!positive(next.quantity))return null;
  const before=resolveGrams(known),after=resolveGrams(next);
  if(before!=null&&after!=null)return after/before;
  // A serving nobody has weighed: more servings hold more of it, and a weight typed for it is what all of it weighs.
  if(before==null)return next.unit==='g'?1:positive(known.quantity)?next.quantity/known.quantity:null;
  // From a weighed amount to a serving without a weight: the figures stand for one serving until it has one.
  return next.quantity;
}

export function withBasis<T extends AmountDraft>(amount:FoodAmount<T>,change:Partial<AmountBasis>):FoodAmount<T>{
  const next={...basisOf(amount.draft),...change};
  const by=ratio(amount.known,next);
  if(by==null)return {...amount,draft:{...amount.draft,...next}};
  return {...amount,draft:{...amount.draft,...scaleNutrients(amount.known,by),...next},at:next};
}

/** A figure entered by hand is true for the amount on screen, so later amounts are worked out from there. */
export function withNutrient<T extends AmountDraft>(amount:FoodAmount<T>,key:keyof NutrientValues,value:number|null):FoodAmount<T>{
  const draft={...amount.draft,[key]:value};
  return {...amount,draft,known:knownAt(draft,amount.at)};
}

/** Every serving on offer, the one in use first when it is not already in the list. */
export function servingChoices({draft,servings}:FoodAmount<AmountDraft>):Portion[]{
  const current=draft.unit==='serving'?validPortion({label:draft.portionLabel,grams:draft.portionGrams}):undefined;
  if(!current)return servings;
  return servings.some(portion=>sameLabel(portion.label,current.label))
    ?servings.map(portion=>sameLabel(portion.label,current.label)?current:portion)
    :mergePortions([current],servings);
}

const PORTION_CHOICE='portion:';

/** The unit select's value for an amount: `g`, `serving`, or a named serving. */
export const unitChoiceOf=({unit,portionLabel}:AmountDraft)=>unit==='g'?'g':portionLabel?.trim()?PORTION_CHOICE+portionLabel.trim():'serving';

/**
 * The units a food can be counted in. A provider's nutrients are per 100 g (or ml), so a serving nobody weighed
 * cannot be scaled from them: it is offered for hand-entered food, or when it is already the one in use.
 */
export function unitOptionsOf(amount:FoodAmount<AmountDraft>,offerUnweighed:boolean):{value:string;label:string}[]{
  const {draft}=amount;
  const measure=measureOf(draft),choice=unitChoiceOf(draft);
  const listed=servingChoices(amount).map(portion=>({value:PORTION_CHOICE+portion.label,label:`${portion.label} · ${inputAmount(portion.grams,3)} ${measure}`}));
  const unfinished=choice.startsWith(PORTION_CHOICE)&&!listed.some(option=>option.value===choice);
  return [
    {value:'g',label:measure==='ml'?'Millilitres':'Grams'},
    ...listed,
    ...(unfinished?[{value:choice,label:draft.portionLabel!}]:[]),
    ...(offerUnweighed||choice==='serving'?[{value:'serving',label:'Serving (weight unknown)'}]:[]),
  ];
}

export const chooseUnitOption=<T extends AmountDraft>(amount:FoodAmount<T>,value:string)=>
  chooseUnit(amount,value==='g'?'g':value==='serving'?null:{label:value.slice(PORTION_CHOICE.length)});

/** Counts the same food another way: `g`, a listed serving by its label, or a serving of unknown weight (null). */
export function chooseUnit<T extends AmountDraft>(amount:FoodAmount<T>,choice:'g'|{label:string}|null):FoodAmount<T>{
  const {draft,at}=amount;
  const servings=servingChoices(amount);
  const knownGrams=resolveGrams(amount.known);
  // The figures on screen become the known ones, unless those knew a weight that this amount does not.
  const forgetsWeight=knownGrams!=null&&resolveGrams(at)==null;
  const from={...amount,servings,known:forgetsWeight?amount.known:knownAt(draft,at)};
  if(choice==='g'){
    if(draft.unit==='g')return from;
    // The amount stays the same, now in grams. Unweighed food leaves the figure open for what it weighed.
    const grams=resolveGrams(at)??(forgetsWeight?knownGrams*at.quantity:null);
    return {...withBasis(from,{quantity:grams==null?NaN:Number(grams.toFixed(3)),unit:'g',portionLabel:null,portionGrams:null}),chosen:null};
  }
  const portion=choice&&servings.find(item=>sameLabel(item.label,choice.label));
  if(choice&&!portion)return from;
  // Naming a serving that had no weight does not change how many were eaten.
  const quantity=portion&&draft.unit==='serving'&&resolveGrams(at)==null&&positive(draft.quantity)?draft.quantity:1;
  return {...withBasis(from,{quantity,unit:'serving',portionLabel:portion?portion.label:null,portionGrams:portion?portion.grams:null}),chosen:portion?portion.label:null};
}

/**
 * Counts the food in a serving the person defines. Without a usable one the amount returns to `before`. The first
 * use starts at one serving; its count is then left alone while the name and weight are typed.
 */
export function countInServing<T extends AmountDraft>(amount:FoodAmount<T>,before:AmountBasis,portion:Portion|undefined):FoodAmount<T>{
  const {draft}=amount;
  if(portion)return withBasis(amount,{quantity:draft.unit==='serving'?draft.quantity:1,unit:'serving',portionLabel:portion.label,portionGrams:portion.grams});
  const untouched=draft.unit===before.unit&&draft.portionLabel===before.portionLabel&&draft.portionGrams===before.portionGrams;
  return untouched?amount:withBasis(amount,before);
}

/** The nutrients were entered for the serving in use, rather than worked out from another amount. */
export const enteredForServing=({known,draft}:FoodAmount<AmountDraft>)=>
  known.unit==='serving'&&sameLabel(known.portionLabel,draft.portionLabel)&&known.portionGrams===draft.portionGrams;

/**
 * Names or weighs the serving of a hand-entered food. Nutrients entered for that serving stay as they are; ones
 * worked out from another amount follow the new weight.
 */
export function describeOwnServing<T extends AmountDraft>(amount:FoodAmount<T>,serving:{portionLabel:string|null;portionGrams:number|null}):FoodAmount<T>{
  const servings=amount.servings.filter(portion=>!sameLabel(portion.label,amount.chosen));
  const {draft}=amount;
  if(!enteredForServing(amount))return {...withBasis(amount,serving),servings};
  const at={...amount.at,...serving};
  return {...amount,draft:{...draft,...serving},servings,at,known:knownAt(draft,at)};
}

/** Says when the figures shown are not yet those of the amount shown, and what settles it. */
export function amountNotice({draft,known}:FoodAmount<AmountDraft>):string|undefined{
  if(!(known.calories>0))return undefined;
  const weighed=resolveGrams(known);
  if(weighed==null)return draft.unit==='g'?'This serving had no weight, so its nutrients stay as they are. Enter what it weighed.':undefined;
  return draft.unit==='serving'&&draft.portionGrams==null
    ?`These nutrients are for ${number(weighed,1)} ${measureOf(draft)}. Enter what one serving weighs, or correct them.`
    :undefined;
}
