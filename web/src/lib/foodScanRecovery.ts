import { foodScanDraftAfterError, foodScanDraftFromJob, resumeAccountFoodScan, type FoodScanDraft } from './foodScans';
import { database, foodBasketDraftKey, isFoodScanDraft, notifyFoodScanDraftsChanged } from './local';
import { idbGet, idbGetAllKeys } from './idb';
import { isNativeApp } from './nativeApp';

/** Complete only the draft this request started. A late reply must not undo a discard or replace another photo. */
export async function settleSubmittedFoodScan(accountId: string, draft: FoodScanDraft): Promise<boolean> {
  const db = await database();
  const saved = await new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction('food_scans', 'readwrite');
    const store = tx.objectStore('food_scans');
    const key = foodBasketDraftKey(accountId, draft.date);
    const read = store.get(key);
    let changed = false;
    tx.oncomplete = () => resolve(changed);
    tx.onabort = () => reject(tx.error ?? new Error('The scan result could not be saved.'));
    read.onsuccess = () => {
      const current: unknown = read.result;
      if (!isFoodScanDraft(current) || current.id !== draft.id || current.status !== 'submitted') return;
      store.put({ ...draft, updatedAt: Date.now() }, key);
      changed = true;
    };
  });
  if (saved) notifyFoodScanDraftsChanged();
  return saved;
}

export function recoverFoodScansWhenActive(accountId: string): () => void {
  let stopped = false;
  let running = false;
  let checkAgain = false;
  const canRecover = () => !stopped && navigator.onLine && document.visibilityState === 'visible';

  async function recover() {
    if (!canRecover()) return;
    if (running) { checkAgain = true; return; }
    running = true;
    try {
      const db = await database();
      const keys = await idbGetAllKeys(db, 'food_scans');
      for (const key of keys) {
        if (!canRecover()) break;
        if (typeof key !== 'string' || !key.startsWith(`${accountId}:`)) continue;
        const draft = await idbGet<unknown>(db, 'food_scans', key);
        if (!isFoodScanDraft(draft) || draft.status !== 'submitted') continue;
        let completed: FoodScanDraft;
        try {
          const job = await resumeAccountFoodScan(accountId, draft);
          completed = foodScanDraftFromJob(draft, job);
        } catch (error) {
          completed = foodScanDraftAfterError(draft, error);
        }
        if (!stopped && completed.status !== 'submitted') await settleSubmittedFoodScan(accountId, completed);
      }
    } catch { /* The saved draft remains untouched if local storage cannot be read. */ }
    finally {
      running = false;
      if (checkAgain) { checkAgain = false; void recover(); }
    }
  }

  const wake = () => void recover();
  let nativeListener: { remove(): Promise<void> } | undefined;
  if (isNativeApp()) {
    void import('@capacitor/app').then(async ({ App }) => {
      if (stopped) return;
      const listener = await App.addListener('appStateChange', ({ isActive }) => { if (isActive) wake(); });
      if (stopped) await listener.remove();
      else nativeListener = listener;
    }).catch(() => { /* Browser visibility and connectivity events also trigger recovery. */ });
  }
  window.addEventListener('online', wake);
  window.addEventListener('pageshow', wake);
  window.addEventListener('focus', wake);
  document.addEventListener('visibilitychange', wake);
  wake();
  return () => {
    stopped = true;
    window.removeEventListener('online', wake);
    window.removeEventListener('pageshow', wake);
    window.removeEventListener('focus', wake);
    document.removeEventListener('visibilitychange', wake);
    void nativeListener?.remove().catch(() => {});
  };
}
