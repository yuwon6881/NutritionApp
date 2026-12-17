import { aiFoodLineKey, lineFromAi, type BasketLine } from './foodBasket';
import { notifyFoodBatchChanged, parseFoodBatch, putFoodBatch } from './foodBatchStore';
import type { FoodScanDraft } from './foodScans';
import { idbGet, idbGetAllKeys } from './idb';
import { database, foodBasketDraftKey, isFoodScanDraft, notifyFoodScanDraftsChanged } from './local';
import { parseAiEstimate } from './logFood';

/*
 * Each diary date has one scan slot (`account:date`) that the food dialog edits. A scan that should
 * keep running, or wait for review, while another starts is parked under `account:date:id`. Both keys
 * share the account prefix, so recovery, counting and local-data removal cover parked scans as well.
 */
export function parkedFoodScanKey(account: string, scan: Pick<FoodScanDraft, 'date' | 'id'>): string {
  return `${foodBasketDraftKey(account, scan.date)}:${scan.id}`;
}

export interface StoredFoodScan {
  draft: FoodScanDraft;
  parked: boolean;
}

interface LocatedScan {
  key: string;
  draft: FoodScanDraft;
}

/** Finds a scan in its date's slot or among the parked ones, inside the caller's transaction. */
function locate(store: IDBObjectStore, account: string, scan: Pick<FoodScanDraft, 'date' | 'id'>, found: (located: LocatedScan | null) => void) {
  const slotKey = foodBasketDraftKey(account, scan.date);
  const slot = store.get(slotKey);
  slot.onsuccess = () => {
    const current: unknown = slot.result;
    if (isFoodScanDraft(current) && current.id === scan.id) { found({ key: slotKey, draft: current }); return; }
    const parkedKey = parkedFoodScanKey(account, scan);
    const parked = store.get(parkedKey);
    parked.onsuccess = () => {
      const value: unknown = parked.result;
      found(isFoodScanDraft(value) && value.id === scan.id ? { key: parkedKey, draft: value } : null);
    };
  };
}

async function transact<T>(stores: string[], initial: T, work: (tx: IDBTransaction, settle: (value: T) => void, guard: (action: () => void) => void) => void): Promise<T> {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    let outcome = initial;
    let failure: unknown;
    tx.oncomplete = () => resolve(outcome);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('The scan could not be saved on this device.'));
    work(tx, value => { outcome = value; }, action => {
      try { action(); } catch (error) { failure = error; tx.abort(); }
    });
  });
}

/** Completes only the scan this request started. A late reply must not undo a discard or replace another photo. */
export async function settleSubmittedFoodScan(account: string, completed: FoodScanDraft): Promise<boolean> {
  const saved = await transact(['food_scans'], false, (tx, settle) => {
    const store = tx.objectStore('food_scans');
    locate(store, account, completed, located => {
      if (located?.draft.status !== 'submitted') return;
      store.put({ ...located.draft, ...completed, updatedAt: Date.now() }, located.key);
      settle(true);
    });
  });
  if (saved) notifyFoodScanDraftsChanged();
  return saved;
}

/** Moves a date's scan out of the slot so another can start while this one runs or waits for review. */
export async function parkFoodScan(account: string, scan: Pick<FoodScanDraft, 'date' | 'id'>): Promise<boolean> {
  const moved = await transact(['food_scans'], false, (tx, settle) => {
    const store = tx.objectStore('food_scans');
    const slotKey = foodBasketDraftKey(account, scan.date);
    const slot = store.get(slotKey);
    slot.onsuccess = () => {
      const current: unknown = slot.result;
      if (!isFoodScanDraft(current) || current.id !== scan.id) return;
      store.put(current, parkedFoodScanKey(account, current));
      store.delete(slotKey);
      settle(true);
    };
  });
  if (moved) notifyFoodScanDraftsChanged();
  return moved;
}

/** Puts a parked scan back in its date's slot for the food dialog; whatever held the slot is parked, never dropped. */
export async function openParkedFoodScan(account: string, scan: Pick<FoodScanDraft, 'date' | 'id'>): Promise<boolean> {
  const opened = await transact(['food_scans'], false, (tx, settle) => {
    const store = tx.objectStore('food_scans');
    const slotKey = foodBasketDraftKey(account, scan.date);
    locate(store, account, scan, located => {
      if (!located) return;
      settle(true);
      if (located.key === slotKey) return;
      const slot = store.get(slotKey);
      slot.onsuccess = () => {
        const current: unknown = slot.result;
        if (isFoodScanDraft(current)) store.put(current, parkedFoodScanKey(account, current));
        store.put(located.draft, slotKey);
        store.delete(located.key);
      };
    });
  });
  if (opened) notifyFoodScanDraftsChanged();
  return opened;
}

/** Removes a finished scan the person no longer wants. A running scan stays until it has an answer. */
export async function dismissFoodScan(account: string, scan: Pick<FoodScanDraft, 'date' | 'id'>): Promise<boolean> {
  const removed = await transact(['food_scans'], false, (tx, settle) => {
    const store = tx.objectStore('food_scans');
    locate(store, account, scan, located => {
      if (!located || located.draft.status === 'submitted') return;
      store.delete(located.key);
      settle(true);
    });
  });
  if (removed) notifyFoodScanDraftsChanged();
  return removed;
}

export async function listFoodScans(account: string): Promise<StoredFoodScan[]> {
  const db = await database();
  const prefix = `${account}:`;
  const scans: StoredFoodScan[] = [];
  for (const key of await idbGetAllKeys(db, 'food_scans')) {
    if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
    const draft = await idbGet<unknown>(db, 'food_scans', key);
    if (isFoodScanDraft(draft)) scans.push({ draft, parked: key !== foodBasketDraftKey(account, draft.date) });
  }
  return scans.sort((left, right) => (left.draft.capturedAt ?? 0) - (right.draft.capturedAt ?? 0));
}

/** Meal photos and descriptions describe what was eaten; a label still needs the amount, so it waits for review. */
export function joinsBatch(draft: FoodScanDraft): boolean {
  return draft.status === 'review' && draft.mode !== 'label' && !!draft.resultJson;
}

/**
 * Moves a finished estimate into its date's batch and retires the scan in one transaction, so a
 * second tab, a retry or a crash can neither add the foods twice nor lose them. Nothing is logged.
 * Returns null when the scan is gone or is not one that joins a batch.
 */
export async function deliverFoodScan(
  account: string,
  scan: Pick<FoodScanDraft, 'date' | 'id'>,
  mealTimeFor: (draft: FoodScanDraft) => string,
): Promise<BasketLine[] | null> {
  const added = await transact<BasketLine[] | null>(['food_scans', 'food_drafts'], null, (tx, settle, guard) => {
    const scans = tx.objectStore('food_scans');
    locate(scans, account, scan, located => {
      if (!located || !joinsBatch(located.draft)) return;
      const { draft } = located;
      const batches = tx.objectStore('food_drafts');
      const batchKey = foodBasketDraftKey(account, draft.date);
      const read = batches.get(batchKey);
      read.onsuccess = () => guard(() => {
        const batch = parseFoodBatch(read.result);
        const existing = new Set(batch.lines.map(line => line.key));
        const lines = parseAiEstimate(draft.resultJson!).foods
          .map((food, index) => ({ ...lineFromAi(food, 'AI estimate'), key: aiFoodLineKey(draft.id, index) }))
          .filter(line => !existing.has(line.key));
        // A batch already started keeps its meal time; only a new one takes the moment of capture.
        putFoodBatch(batches, batchKey, batch.lines.length
          ? { ...batch, lines: [...batch.lines, ...lines] }
          : { lines, time: mealTimeFor(draft) });
        scans.delete(located.key);
        settle(lines);
      });
    });
  });
  if (added) {
    notifyFoodBatchChanged({ account, date: scan.date, delivered: added.map(line => line.name) });
    notifyFoodScanDraftsChanged();
  }
  return added;
}

const watched = new Set<string>();
const seen = new Set<string>();

/**
 * The food dialog follows its own request to the end. Until it lets go, background recovery and
 * delivery leave that scan alone; `handled` says the person saw the outcome, so it is not announced again.
 */
export function watchFoodScan(id: string): (handled: boolean) => void {
  watched.add(id);
  seen.delete(id);
  return handled => {
    if (!watched.delete(id)) return;
    if (handled) seen.add(id);
    notifyFoodScanDraftsChanged();
  };
}

export function isFoodScanWatched(id: string): boolean {
  return watched.has(id);
}

export function wasFoodScanSeen(id: string): boolean {
  return seen.has(id);
}
