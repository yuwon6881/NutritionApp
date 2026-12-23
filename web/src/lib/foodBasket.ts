import type {AiFood,Entry,Measure,Nutrients,Portion} from '../types';
import {QUICK_ADD_SOURCE,rescaleNutrients} from './nutrients';
import {parsePortions} from './portions';

export interface BasketLine extends Nutrients {
  key:string;
  quantity:number;
  unit:'g'|'serving';
  portionLabel:string|null;
  portionGrams:number|null;
  /** What `quantity` and `portionGrams` are measured in; absent means grams. */
  measure?:Measure;
  portions:Portion[];
}

/** Foods one batch can be logged with. */
export const MAX_BATCH_FOODS=20;

export function lineKey(name:string,source:string):string{
  return `${source}|${name.trim().toLowerCase()}`;
}

export function aiFoodLineKey(operationId:string,index:number):string{
  return `ai:${operationId}:${index}`;
}

export function lineFromQuickAdd(
  input:{calories:number;name?:string|null;protein?:number|null;carbs?:number|null;fat?:number|null},
  id:string=crypto.randomUUID().slice(0,8),
):BasketLine{
  const name=input.name?.trim()||'Quick add';
  return {
    key:`${lineKey(name,QUICK_ADD_SOURCE)}_${id}`,
    name,
    calories:input.calories,
    protein:input.protein??null,
    carbs:input.carbs??null,
    fat:input.fat??null,
    fiber:null,
    source:QUICK_ADD_SOURCE,
    quantity:1,
    unit:'serving',
    portionLabel:null,
    portionGrams:null,
    portions:[],
  };
}

export function lineFromPer100(item:Nutrients&{name:string;source:string;portions?:Portion[];portionsJson?:string;measure?:Measure}):BasketLine{
  const portions=parsePortions(item.portions?JSON.stringify(item.portions):item.portionsJson);
  const line:BasketLine={
    key:lineKey(item.name,item.source),
    name:item.name,
    quantity:100,
    unit:'g',
    portionLabel:null,
    portionGrams:null,
    ...(item.measure==='ml'?{measure:'ml' as const}:{}),
    portions,
    calories:item.calories,
    protein:item.protein,
    carbs:item.carbs,
    fat:item.fat,
    fiber:item.fiber,
    source:item.source,
  };
  const portion=portions[0];
  return portion?rescaleNutrients(line,{quantity:1,unit:'serving',portionLabel:portion.label,portionGrams:portion.grams}):line;
}

export function lineFromAi(food:AiFood,source='AI estimate'):BasketLine{
  return {
    key:lineKey(food.name,source),
    name:food.name,
    quantity:food.quantity,
    unit:food.unit,
    portionLabel:food.portionLabel??null,
    portionGrams:food.portionGrams??null,
    portions:food.portionLabel&&food.portionGrams!=null?[{label:food.portionLabel,grams:food.portionGrams}]:[],
    calories:food.calories,
    protein:food.protein,
    carbs:food.carbs,
    fat:food.fat,
    fiber:food.fiber,
    source,
  };
}

export interface BasketTotals {
  calories:number;
  count:number;
  protein:number|null;
  carbs:number|null;
  fat:number|null;
  fiber:number|null;
}

export function basketTotals(lines:BasketLine[]):BasketTotals{
  const count=lines.length;
  const calories=lines.reduce((sum,line)=>sum+(line.calories||0),0);

  const calcNutrient=(key:'protein'|'carbs'|'fat'|'fiber'):number|null=>{
    const knownLines=lines.filter(l=>l[key]!=null);
    return knownLines.length>0?knownLines.reduce((sum,l)=>sum+l[key]!,0):null;
  };

  return {
    calories,
    count,
    protein:calcNutrient('protein'),
    carbs:calcNutrient('carbs'),
    fat:calcNutrient('fat'),
    fiber:calcNutrient('fiber'),
  };
}

export function foodAmountError(food:Pick<BasketLine,'calories'|'protein'|'carbs'|'fat'|'fiber'|'quantity'|'portionGrams'>):string|undefined{
  const valid=(value:number,min:number,max:number)=>Number.isFinite(value)&&value>=min&&value<=max;
  if(!valid(food.quantity,.001,100000))return 'Enter a quantity between 0.001 and 100,000.';
  if(food.portionGrams!=null&&!valid(food.quantity*food.portionGrams,.001,100000))return 'Reduce the quantity to 100,000 g or mL in total.';
  if(!valid(food.calories,0,20000))return 'Keep the portion at 20,000 kcal or less.';
  if([food.protein,food.carbs,food.fat,food.fiber].some(value=>value!=null&&!valid(value,0,3000)))return 'Keep each nutrient at 3,000 g or less.';
}

export function basketEntries(
  lines:BasketLine[],
  stamp:{date:string;time:string|null}
):Omit<Entry,'id'|'revision'|'deleted'>[]{
  return lines.map(({key:_,portions:__,...line})=>({
    ...line,
    ...stamp,
  }));
}
