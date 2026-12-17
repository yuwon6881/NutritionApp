import { foodScanDraftAfterError, foodScanDraftFromJob, resumeAccountFoodScan, type FoodScanDraft } from './foodScans';
import { isFoodScanWatched, listFoodScans, settleSubmittedFoodScan } from './foodScanQueue';
import { isNativeApp } from './nativeApp';

/** A scan the server has not finished is asked about again while the app stays open. */
const RETRY_MS = 30_000;

export function recoverFoodScansWhenActive(accountId: string): () => void {
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const inFlight = new Set<string>();
  const canRecover = () => !stopped && navigator.onLine && document.visibilityState === 'visible';

  const scheduleRetry = () => {
    if (stopped || retry !== undefined) return;
    retry = setTimeout(() => { retry = undefined; void recover(); }, RETRY_MS);
  };

  async function resume(draft: FoodScanDraft) {
    inFlight.add(draft.id);
    try {
      let completed: FoodScanDraft;
      try {
        completed = foodScanDraftFromJob(draft, await resumeAccountFoodScan(accountId, draft));
      } catch (error) {
        completed = foodScanDraftAfterError(draft, error);
      }
      if (stopped) return;
      if (completed.status === 'submitted') scheduleRetry();
      else await settleSubmittedFoodScan(accountId, completed);
    } catch { /* The saved scan stays submitted and is tried again on the next wake. */ }
    finally { inFlight.delete(draft.id); }
  }

  async function recover() {
    if (!canRecover()) return;
    try {
      for (const { draft } of await listFoodScans(accountId)) {
        if (!canRecover()) return;
        if (draft.status !== 'submitted' || inFlight.has(draft.id) || isFoodScanWatched(draft.id)) continue;
        void resume(draft);
      }
    } catch { /* The saved drafts remain untouched if local storage cannot be read. */ }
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
  window.addEventListener('nutrition-scan-drafts-changed', wake);
  document.addEventListener('visibilitychange', wake);
  wake();
  return () => {
    stopped = true;
    clearTimeout(retry);
    window.removeEventListener('online', wake);
    window.removeEventListener('pageshow', wake);
    window.removeEventListener('focus', wake);
    window.removeEventListener('nutrition-scan-drafts-changed', wake);
    document.removeEventListener('visibilitychange', wake);
    void nativeListener?.remove().catch(() => {});
  };
}
