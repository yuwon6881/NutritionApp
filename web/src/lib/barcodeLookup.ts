import type {Food,FoodSearchResult} from '../types';
import {api} from './api';
import {foodToSearchResult} from './logFood';

/** Finds a packaged food by its digits. One the person linked to a saved food answers from this device, offline too. */
export async function lookUpBarcode(foods:readonly Food[],code:string,signal?:AbortSignal,skipAvailabilityRetry=false):Promise<FoodSearchResult>{
  const digits=code.trim();
  const saved=foods.find(food=>!food.deleted&&food.barcode?.trim()===digits);
  return saved?foodToSearchResult(saved):api<FoodSearchResult>('/foods/barcode/'+encodeURIComponent(digits),undefined,'GET',{signal,skipAvailabilityRetry});
}
