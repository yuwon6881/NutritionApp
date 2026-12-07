import type { AppState, BodyDraft, Food, LocalData, Mutation, MutationConflict, PhysiqueDraft } from '../types';
import type { SavedFoodsCache } from './savedFoods';
import type { BasketLine } from './foodBasket';
import type { FoodScanDraft } from './foodScans';
import { idbDelete, idbGet, idbGetAllKeys, idbPut } from './idb';
import { migrateV1ToV2 } from './localMigration';
import {publishAccountWork} from './accountWork';
import {DATABASE_VERSION,upgradeLocalDatabase} from './localSchema';
import {readRetainedMutations as readPersistedMutations,type RetainedMutations} from './retainedMutations';

export { idbDelete, idbGet, idbGetAllKeys, idbPut };
export * from './localMigration';
export * from './localDataRemoval';
export * from './push/deviceStorage';

let connection: Promise<IDBDatabase> | undefined;
let databaseInvalidated = false;
let databaseFailure = '';

const DATABASE_OPEN_TIMEOUT_MS = 10_000;

export type LocalDatabaseErrorCode = 'timeout' | 'unavailable' | 'versionchange';

export class LocalDatabaseError extends Error {
  constructor(readonly code: LocalDatabaseErrorCode, message: string) {
    super(message);
    this.name = 'LocalDatabaseError';
  }
}

export function resetDatabaseConnectionForTests(): void {
  connection = undefined;
  databaseInvalidated = false;
  databaseFailure = '';
}

export function getLocalDatabaseFailure(): string {
  return databaseFailure;
}

function reportDatabaseFailure(error: LocalDatabaseError): void {
  databaseFailure = error.message;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('nutrition-local-database-error', { detail: error.message }));
}

export function database(): Promise<IDBDatabase> {
  if (databaseInvalidated) {
    return Promise.reject(new LocalDatabaseError('versionchange', 'Nutrition storage changed in another tab. Reload the app before continuing.'));
  }
  if (connection) return connection;

  let opening: Promise<IDBDatabase>;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    let blocked = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      const error = blocked
        ? new LocalDatabaseError('timeout', 'Local Nutrition data is blocked by another open tab. Close older Nutrition tabs and reload; unsynced data has not been submitted.')
        : new LocalDatabaseError('timeout', 'Local Nutrition data storage did not open. Reload the app; unsynced data has not been submitted.');
      reportDatabaseFailure(error);
      reject(error);
    }, DATABASE_OPEN_TIMEOUT_MS);
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open('nutrition-local', DATABASE_VERSION);
    } catch {
      clearTimeout(timeout);
      settled = true;
      const error = new LocalDatabaseError('unavailable', 'Local Nutrition data storage is unavailable. Reload the app; unsynced data has not been submitted.');
      reportDatabaseFailure(error);
      reject(error);
      return;
    }
    request.onblocked = () => { blocked = true; };
    request.onupgradeneeded = (event) => upgradeLocalDatabase(request.result, event.oldVersion);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        databaseInvalidated = true;
        if (connection === opening) connection = undefined;
        const error = new LocalDatabaseError('versionchange', 'Nutrition storage changed in another tab. Reload the app before continuing; unsynced data has not been submitted.');
        reportDatabaseFailure(error);
      };
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      clearTimeout(timeout);
      databaseInvalidated = false;
      databaseFailure = '';
      resolve(db);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      const error = new LocalDatabaseError('unavailable', 'Local Nutrition data storage could not be opened. Reload the app; unsynced data has not been submitted.');
      reportDatabaseFailure(error);
      reject(error);
    };
  });
  connection = opening;
  // A failed open must not stay cached: the next call (a retry, a wake, a new action) opens afresh.
  opening.catch(() => { if (connection === opening) connection = undefined; });
  return opening;
}

export async function readSavedFoods(user: string): Promise<SavedFoodsCache | undefined> {
  const db = await database();
  return idbGet(db, 'saved_foods', user);
}

export async function saveSavedFoods(user: string, foods: Food[], revision: number): Promise<void> {
  const db = await database();
  return idbPut(db, 'saved_foods', { foods, revision, fetchedAt: Date.now(), loaded: true }, user);
}

export async function readRetainedMutations(user:string):Promise<RetainedMutations>{
  return readPersistedMutations(await database(),user);
}

export async function readMutations(user: string): Promise<Mutation[]> {
  return (await readRetainedMutations(user)).queue;
}

export async function saveMutations(user: string, queue: Mutation[],conflicts?:MutationConflict[]): Promise<void> {
  const db = await database();
  const saved=conflicts===undefined?await readRetainedMutations(user):undefined;
  return idbPut(db, 'mutations', {queue,conflicts:conflicts??saved?.conflicts??[]}, user);
}

export interface StoredDrafts {
  photoDrafts?: PhysiqueDraft[];
  bodyDrafts?: BodyDraft[];
}

export async function readDrafts(user: string): Promise<StoredDrafts> {
  const db = await database();
  const record = await idbGet<StoredDrafts>(db, 'drafts', user);
  return record ?? {};
}

export async function saveDrafts(user: string, drafts: StoredDrafts): Promise<void> {
  const db = await database();
  return idbPut(db, 'drafts', drafts, user);
}

export async function readFoodBasketDraft(user: string, date: string): Promise<BasketLine[]> {
  const db = await database();
  const record = await idbGet<{ version: number; lines: unknown }>(db, 'food_drafts', foodBasketDraftKey(user, date));
  if (record?.version !== 1 || !Array.isArray(record.lines)) return [];
  return record.lines.filter(isBasketLine);
}

export function isBasketLine(value: unknown): value is BasketLine {
  if (!value || typeof value !== 'object') return false;
  const line = value as Partial<BasketLine>;
  const finiteOrNull = (number: unknown) => number === null || (typeof number === 'number' && Number.isFinite(number));
  return typeof line.key === 'string' && typeof line.name === 'string' && typeof line.source === 'string' &&
    typeof line.quantity === 'number' && Number.isFinite(line.quantity) && line.quantity > 0 &&
    (line.unit === 'g' || line.unit === 'serving') && typeof line.calories === 'number' && Number.isFinite(line.calories) &&
    finiteOrNull(line.protein) && finiteOrNull(line.carbs) && finiteOrNull(line.fat) && finiteOrNull(line.fiber) &&
    (line.portionLabel === null || typeof line.portionLabel === 'string') && finiteOrNull(line.portionGrams) &&
    Array.isArray(line.portions) && line.portions.every(portion => typeof portion?.label === 'string' &&
      typeof portion.grams === 'number' && Number.isFinite(portion.grams) && portion.grams > 0);
}

export async function saveFoodBasketDraft(user: string, date: string, lines: BasketLine[]): Promise<void> {
  const db = await database();
  const key = foodBasketDraftKey(user, date);
  if (lines.length === 0) return idbDelete(db, 'food_drafts', key);
  return idbPut(db, 'food_drafts', { version: 1, updatedAt: Date.now(), lines }, key);
}

export function foodBasketDraftKey(user: string, date: string): string {
  return `${user}:${date}`;
}

export function isFoodBasketDraftKeyLoaded(loadedKey: string | null, user: string, date: string): boolean {
  return loadedKey === foodBasketDraftKey(user, date);
}

export async function readFoodScanDraft(user: string, date: string): Promise<FoodScanDraft | undefined> {
  const db = await database();
  const record = await idbGet<FoodScanDraft>(db, 'food_scans', foodBasketDraftKey(user, date));
  return isFoodScanDraft(record, date) ? record : undefined;
}

type FoodScanDraftWrite =
  | {draft: FoodScanDraft; autosave?: boolean}
  | {date: string; capturedId?: string};

function sameFoodScanInput(left: FoodScanDraft, right: FoodScanDraft): boolean {
  return left.mode === right.mode && left.description === right.description
    && left.imageBase64 === right.imageBase64
    && JSON.stringify(left.pendingBarcode ?? null) === JSON.stringify(right.pendingBarcode ?? null);
}

export async function writeFoodScanDraft(user: string, change: FoodScanDraftWrite): Promise<boolean> {
  if ('draft' in change && !isFoodScanDraft(change.draft)) throw new Error('The saved food scan draft is invalid.');
  const db = await database();
  const saved=await new Promise<boolean>((resolve,reject)=>{
    const tx=db.transaction('food_scans','readwrite');
    const store=tx.objectStore('food_scans');
    const key=foodBasketDraftKey(user,'date' in change?change.date:change.draft.date);
    const read=store.get(key);
    let blocked=false;
    let changed=false;
    tx.onabort=()=>reject(tx.error??new Error('The food scan draft could not be saved.'));
    tx.oncomplete=()=>blocked?reject(new Error('A scan for this date is already running. Reopen it to continue.')):resolve(changed);
    read.onsuccess=()=>{
      const current:unknown=read.result;
      const prior=isFoodScanDraft(current)?current:undefined;
      // Delayed editor changes must never replace a submitted, completed, or matching failed estimate, even from another tab.
      if('date' in change){
        if(change.capturedId!==undefined&&(prior?.id!==change.capturedId||prior.status!=='captured'))return;
        store.delete(key);
      }else{
        const {draft,autosave}=change;
        if(prior?.status==='review'&&(autosave||prior.id===draft.id))return;
        if(prior?.status==='failed'&&autosave&&sameFoodScanInput(prior,draft))return;
        if(prior?.status==='submitted'){
          if(autosave)return;
          const sameRequest=prior.id===draft.id&&sameFoodScanInput(prior,draft);
          if(!sameRequest||draft.status!=='submitted'){blocked=true;return;}
        }
        store.put({...draft,version:1,updatedAt:Date.now()},key);
      }
      changed=true;
    };
  });
  if(saved)notifyFoodScanDraftsChanged();
  return saved;
}

export function notifyFoodScanDraftsChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('nutrition-scan-drafts-changed'));
}

export function isFoodScanDraft(value: unknown, date?: string): value is FoodScanDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as Partial<FoodScanDraft>;
  return draft.version === 1 && typeof draft.id === 'string' && draft.id.length > 0 &&
    typeof draft.date === 'string' && (!date || draft.date === date) &&
    ['photo', 'label', 'description'].includes(draft.mode ?? '') &&
    typeof draft.description === 'string' &&
    (draft.imageBase64 === null || typeof draft.imageBase64 === 'string') &&
    ['captured', 'submitted', 'review', 'failed'].includes(draft.status ?? '') &&
    (draft.resultJson == null || typeof draft.resultJson === 'string') &&
    (draft.error == null || typeof draft.error === 'string') &&
    (draft.pendingBarcode == null || (typeof draft.pendingBarcode.code === 'string' &&
      (draft.pendingBarcode.purpose === 'log' || draft.pendingBarcode.purpose === 'recipe')));
}

export async function readLocal(user: string, includeSavedFoods = true): Promise<LocalData | undefined> {
  const db = await database();
  await migrateV1ToV2(db, user).catch(() => {});

  const raw = await idbGet<LocalData>(db, 'accounts', user);
  if (!raw) return undefined;

  if(raw.state.foods?.length)await import('./localSnapshot').then(module=>module.compactAccountSnapshot(db,user)).catch(()=>{
    // Keep the original snapshot readable if atomic compaction cannot finish.
  });

  const [retained,drafts,foodsRecord] = await Promise.all([
    readRetainedMutations(user),
    readDrafts(user),
    includeSavedFoods ? readSavedFoods(user).catch(() => undefined) : Promise.resolve(undefined)
  ]);

  const state: AppState = {
    ...raw.state,
    foods: includeSavedFoods ? foodsRecord?.foods ?? raw.state?.foods ?? [] : []
  };

  const cacheHasLoadedData = Boolean(foodsRecord && foodsRecord.revision===(raw.state.foodRevision??raw.state.revision) &&
    (foodsRecord.loaded === true || foodsRecord.foods.length > 0 || foodsRecord.revision === 0));

  return {
    ...raw,
    state,
    foodsLoaded: includeSavedFoods ? (foodsRecord?cacheHasLoadedData:raw.foodsLoaded===true||Boolean(raw.state?.foods?.length)) : false,
    queue:retained.queue,
    conflicts:retained.conflicts,
    photoDrafts: drafts.photoDrafts ?? raw.photoDrafts,
    bodyDrafts: drafts.bodyDrafts ?? raw.bodyDrafts
  };
}

export async function saveLocal(user: string, data: LocalData, previous?: LocalData): Promise<void> {
  const db = await database();
  const {writeLocalSnapshot}=await import('./localSnapshot');
  await writeLocalSnapshot(db,user,data,previous);
  publishAccountWork(user);
}

export async function saveLocalAndRetireFoodBasketDraft(user: string, data: LocalData, date: string, previous?: LocalData): Promise<void> {
  const db = await database();
  const {writeLocalSnapshot}=await import('./localSnapshot');
  await writeLocalSnapshot(db,user,data,previous,date);
  publishAccountWork(user);
}
