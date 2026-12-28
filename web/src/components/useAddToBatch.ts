import {useEffect,useState} from 'react';
import type {FoodBasketHook} from '../useFoodBasket';
import {foodAmountError,lineKey,MAX_BATCH_FOODS,type BasketLine} from '../lib/foodBasket';
import {ADDED_NOTICE_MS} from '../lib/heldMutations';
import {hapticTick} from '../lib/haptics';

/**
 * Adds a food to the batch without its review, and remembers the last one so it can be taken back.
 * The page's Undo notice cannot be reached behind an open dialog, so the dialog shows its own.
 */
export function useAddToBatch({basket,active,mealTime,onError}:{basket:FoodBasketHook;active:boolean;mealTime:()=>string;onError:(message:string)=>void}){
  const [last,setLast]=useState<{key:string;name:string}|null>(null);
  useEffect(()=>{
    if(!last)return;
    const timer=window.setTimeout(()=>setLast(null),ADDED_NOTICE_MS);
    return()=>window.clearTimeout(timer);
  },[last]);
  useEffect(()=>{if(!active)setLast(null);},[active]);

  const add=async(line:BasketLine):Promise<boolean>=>{
    const problem=basket.lines.length>=MAX_BATCH_FOODS
      ?`A batch holds up to ${MAX_BATCH_FOODS} foods. Log these first.`
      :foodAmountError(line);
    if(problem){hapticTick('warning');onError(problem);return false;}
    const key=`${lineKey(line.name,line.source)}_${crypto.randomUUID().slice(0,8)}`;
    // The first food sets the batch's meal time, as its review would have.
    if(!basket.time||!basket.lines.length)basket.setTime(mealTime());
    try{await basket.addLineDurably({...line,key});}
    catch(error){hapticTick('warning');onError(error instanceof Error?error.message:'Could not add this food.');return false;}
    onError('');
    hapticTick('selection');
    setLast({key,name:line.name});
    return true;
  };
  const undo=async()=>{
    if(!last)return;
    setLast(null);
    try{await basket.removeLine(last.key);}
    catch(error){onError(error instanceof Error?error.message:'Could not remove this food.');}
  };
  // Once the food has left the batch some other way there is nothing to take back.
  const added=last&&basket.lines.some(line=>line.key===last.key)?last:null;
  return {add,undo,added,dismiss:()=>setLast(null)};
}
