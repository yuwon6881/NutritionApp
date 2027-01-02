import {useCallback,useMemo} from 'react';
import type {FoodSearchResult} from '../types';
import type {NutritionStore} from '../useNutritionStore';
import {today} from '../lib/format';
import {mealTime} from '../lib/foodDiary';
import {rankRecentFoods,usualLine} from '../lib/recentFoods';
import {recentFoodSections} from '../lib/recentFoodSections';
import {loggedFoodsMatching,withSavedFoods} from '../lib/savedFoodSearch';

/** Everything this device can suggest in the Log food dialog: saved foods, recent foods, and both as answers to a search. */
export function useFoodSuggestions({open,store,search}:{
  open:boolean;
  store:NutritionStore;
  search:{
    /** The food search is showing, and not the barcode or the saved foods. */
    active:boolean;
    query:string;
    results:FoodSearchResult[];
    includeRecipes:boolean;
    /** The catalogue cannot be asked or did not answer, so this device answers in its place. */
    unanswered:boolean;
  };
}){
  const {entries,foods,profile}=store.state!;
  const zone=profile?.timeZone;
  const [hours,minutesPast]=mealTime(zone).split(':').map(Number);
  const minutes=hours*60+minutesPast;
  const now=useMemo(()=>({date:today(zone),minutes}),[zone,minutes]);
  const savedFoods=useMemo(()=>open?foods.filter(food=>!food.deleted):[],[open,foods]);
  const recentEntries=useMemo(()=>open?rankRecentFoods(entries,now):[],[open,entries,now]);
  const recentSections=useMemo(()=>recentFoodSections(open?entries:[],now),[open,entries,now]);
  const usualFoodLine=useCallback((food:FoodSearchResult)=>usualLine(food,entries),[entries]);
  const {active,query,results,includeRecipes,unanswered}=search;
  // The person's own foods answer a search alongside the catalogue, and still do when it is unreachable.
  const rows=useMemo(()=>active?withSavedFoods(results,savedFoods,query,includeRecipes,unanswered):results,[active,results,savedFoods,query,includeRecipes,unanswered]);
  // A logged entry holds its amount and not its values per 100 g, so a recipe cannot take one as an ingredient.
  const loggedBefore=useMemo(()=>active&&unanswered&&includeRecipes?loggedFoodsMatching(entries,query,now,rows):[],[active,unanswered,includeRecipes,entries,query,now,rows]);
  return {minutes,savedFoods,recentEntries,recentSections,usualFoodLine,rows,loggedBefore};
}
