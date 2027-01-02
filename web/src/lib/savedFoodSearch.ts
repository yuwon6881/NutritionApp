import type {Entry,Food,FoodSearchResult} from '../types';
import {isFatSecretSource} from './foodSources';
import {barcodeValue,foodToSearchResult,isRecipe} from './logFood';
import {rankRecentFoods,type RecentFoodContext} from './recentFoods';

/**
 * What a saved food is. A recipe is built from ingredients; a provider food is a catalogue result the
 * person starred; everything else is a food they entered themselves (typed, or read from a label).
 * Being a favourite is separate from all three.
 */
export type SavedFoodKind='recipe'|'custom'|'provider';

/** Catalogue sources the API stamps on its results; a saved food carrying one came from a provider. */
const isProviderSource=(source:string)=>/^(USDA FoodData Central|Open Food Facts)/.test(source)||isFatSecretSource(source);

export function savedFoodKind(food:Food):SavedFoodKind{
  if(isRecipe(food))return 'recipe';
  return isProviderSource(food.source)?'provider':'custom';
}

export const searchWords=(text:string)=>text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// A search asks every saved and logged food for its words on each letter, so a food is split once.
const foodWords=new WeakMap<object,readonly string[]>();
function wordsOf(food:{name:string}):readonly string[]{
  let known=foodWords.get(food);
  if(!known)foodWords.set(food,known=searchWords(food.name));
  return known;
}

/** A food answers a search when its name carries every word of the query, as a word start. */
export function namesEveryWord(food:{name:string},queryWords:readonly string[]){
  const nameWords=wordsOf(food);
  return queryWords.every(word=>nameWords.some(candidate=>candidate.startsWith(word)));
}

/** What a saved food shows as in a list of results; one object per food, so an unchanged row is not drawn again. */
const savedResults=new WeakMap<Food,FoodSearchResult>();
export function savedResult(food:Food):FoodSearchResult{
  let known=savedResults.get(food);
  if(!known){
    const kind=savedFoodKind(food);
    savedResults.set(food,known={...foodToSearchResult(food),...(kind==='provider'?{}:{saved:kind})});
  }
  return known;
}

/**
 * The person's own foods that a food search should answer with: custom foods, and recipes where a
 * recipe may be chosen. Starred provider foods are left to the catalogue, which already returns them,
 * unless it cannot be reached (`includeProvider`).
 * Search needs three characters, the same floor as the catalogue request.
 */
export function savedFoodsMatching(foods:readonly Food[],query:string,includeRecipes:boolean,includeProvider=false):Food[]{
  const trimmed=query.trim();
  if(trimmed.length<3)return [];
  const queryWords=searchWords(trimmed);
  if(!queryWords.length)return [];
  return foods.filter(food=>{
    if(food.deleted||!namesEveryWord(food,queryWords))return false;
    const kind=savedFoodKind(food);
    return kind==='provider'?includeProvider:kind==='custom'||includeRecipes;
  }).sort((a,b)=>Number(b.favourite)-Number(a.favourite)||a.name.localeCompare(b.name));
}

/**
 * Catalogue results with the person's matching foods ahead of them. A catalogue row that is the same
 * food (same barcode, or same name and source, as when it was rebuilt from a diary entry) gives way
 * to the saved one, so nothing is listed twice.
 */
export function withSavedFoods(results:readonly FoodSearchResult[],foods:readonly Food[],query:string,includeRecipes:boolean,includeProvider=false):FoodSearchResult[]{
  const matches=savedFoodsMatching(foods,query,includeRecipes,includeProvider);
  if(!matches.length)return [...results];
  const matchFor=(food:Food,row:FoodSearchResult)=>{
    const barcode=barcodeValue(food.barcode);
    if(barcode&&barcode===barcodeValue(row.code))return true;
    const sameName=food.name.trim().toLowerCase()===row.name.trim().toLowerCase();
    // A diary entry logged from a saved food carries the "Saved food / …" source, not the food's own.
    return sameName&&(food.source===row.source||row.source.startsWith('Saved food'));
  };
  const sameFood=(row:FoodSearchResult)=>matches.some(food=>matchFor(food,row));
  const own=matches.map(food=>{
    const superseded=results.find(row=>matchFor(food,row));
    if(!superseded?.logged&&!superseded?.lastPortion)return savedResult(food);
    return {
      ...savedResult(food),
      ...(superseded.logged?{logged:true}:{}),
      ...(superseded.lastPortion?{lastPortion:superseded.lastPortion}:{}),
    };
  });
  return [...own,...results.filter(row=>!sameFood(row))];
}

/** At most this many, so a short word cannot list months of the diary. */
const MAX_LOGGED_MATCHES=12;

/**
 * Foods logged before that a search names, for while the catalogue cannot answer: it is what normally returns them.
 * A food already among the rows `shown` is left out.
 */
export function loggedFoodsMatching(entries:readonly Entry[],query:string,context:RecentFoodContext,shown:readonly {name:string}[]):Entry[]{
  const queryWords=query.trim().length<3?[]:searchWords(query);
  if(!queryWords.length)return [];
  const names=new Set(shown.map(food=>food.name.trim().toLowerCase()));
  const named=entries.filter(entry=>!entry.deleted&&namesEveryWord(entry,queryWords)&&!names.has(entry.name.trim().toLowerCase()));
  return rankRecentFoods(named,context,MAX_LOGGED_MATCHES);
}
