import type { BasketLine } from './foodBasket';
import { database, foodBasketDraftKey, isBasketLine } from './local';
import { idbGet, idbGetAllKeys } from './idb';

export const FOOD_BATCH_CHANGED = 'nutrition-food-batch-changed';

/** The unlogged foods for one diary date, with the meal time they will be logged at. */
export interface FoodBatch {
  lines: BasketLine[];
  time?: string;
}

export interface DatedFoodBatch extends FoodBatch {
  date: string;
}

export interface FoodBatchChange {
  account: string;
  date: string;
  /** Names of foods a finished estimate added from outside the open food dialog. */
  delivered?: string[];
}

export function notifyFoodBatchChanged(change: FoodBatchChange): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<FoodBatchChange>(FOOD_BATCH_CHANGED, { detail: change }));
}

export function parseFoodBatch(record: unknown): FoodBatch {
  const saved = record as { version?: number; lines?: unknown; time?: unknown } | undefined;
  if (saved?.version !== 1 || !Array.isArray(saved.lines)) return { lines: [] };
  return {
    lines: saved.lines.filter(isBasketLine),
    ...(typeof saved.time === 'string' ? { time: saved.time } : {}),
  };
}

/** Writes a batch inside the caller's transaction; an empty batch leaves no record behind. */
export function putFoodBatch(store: IDBObjectStore, key: string, batch: FoodBatch): void {
  if (batch.lines.length === 0) store.delete(key);
  else store.put({ version: 1, updatedAt: Date.now(), lines: batch.lines, ...(batch.time ? { time: batch.time } : {}) }, key);
}

export async function readFoodBatch(account: string, date: string): Promise<FoodBatch> {
  const db = await database();
  return parseFoodBatch(await idbGet<unknown>(db, 'food_drafts', foodBasketDraftKey(account, date)));
}

/**
 * Applies a change to the batch as it is saved now, in one transaction. An estimate that finished in
 * the background or another tab may have added foods since the caller last read it.
 */
export async function updateFoodBatch(account: string, date: string, change: (saved: FoodBatch) => FoodBatch): Promise<FoodBatch> {
  const db = await database();
  const key = foodBasketDraftKey(account, date);
  const saved = await new Promise<FoodBatch>((resolve, reject) => {
    const tx = db.transaction('food_drafts', 'readwrite');
    const store = tx.objectStore('food_drafts');
    let next: FoodBatch = { lines: [] };
    let failure: unknown;
    tx.oncomplete = () => resolve(next);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('The food batch could not be saved.'));
    const read = store.get(key);
    read.onsuccess = () => {
      try {
        next = change(parseFoodBatch(read.result));
        putFoodBatch(store, key, next);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
  });
  notifyFoodBatchChanged({ account, date });
  return saved;
}

/** Every unlogged batch this account has on the device, latest date first. */
export async function listFoodBatches(account: string): Promise<DatedFoodBatch[]> {
  const db = await database();
  const prefix = `${account}:`;
  const batches: DatedFoodBatch[] = [];
  for (const key of await idbGetAllKeys(db, 'food_drafts')) {
    if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
    const batch = parseFoodBatch(await idbGet<unknown>(db, 'food_drafts', key));
    if (batch.lines.length) batches.push({ ...batch, date: key.slice(prefix.length) });
  }
  return batches.sort((left, right) => right.date.localeCompare(left.date));
}
