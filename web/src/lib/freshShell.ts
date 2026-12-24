// A plain reload is answered by the service worker's precache. After a deploy that cache can still
// hold the previous index.html, whose hashed chunks no longer exist, so the same failure repeats and
// the Reload button appears to do nothing. Dropping the worker and its caches forces the next load
// to fetch the new shell from the network; the worker registers itself again on that load.
// Only static-shell caches are cleared: local nutrition diary entries live in IndexedDB and are untouched.
const SETTLE_LIMIT_MS = 3000;
const VERSION_CHECK_LIMIT_MS = 8000;
const RELOAD_FLAG = 'nutrition-chunk-reload';
const ENTRY_SCRIPT = /<script[^>]+src="(\/assets\/[^"]+\.js)"/;

async function dropShellCaches(): Promise<void> {
  // Offline, these caches are the only copy of the app there is.
  if (navigator.onLine === false) return;
  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map(registration => registration.unregister()));
  }
  if ('caches' in globalThis) {
    const keys = await caches.keys();
    await Promise.all(keys.map(key => caches.delete(key)));
  }
}

export async function reloadWithFreshShell(reload: () => void = () => location.reload()): Promise<void> {
  // Never let a hung storage call keep the user on the error screen.
  const limit = new Promise<void>(resolve => setTimeout(resolve, SETTLE_LIMIT_MS));
  try {
    await Promise.race([dropShellCaches(), limit]);
  } catch {
    // Reloading anyway is still better than staying on the error screen.
  }
  reload();
}

/// The entry script of the build hosting serves now, or null without a real answer. A weak connection
/// fails the same downloads as a new version while the browser still reports being online.
async function liveEntry(): Promise<string | null> {
  if (navigator.onLine === false) return null;
  try {
    const response = await fetch('/', { cache: 'no-store', signal: AbortSignal.timeout(VERSION_CHECK_LIMIT_MS) });
    return response.ok ? ENTRY_SCRIPT.exec(await response.text())?.[1] ?? null : null;
  } catch {
    return null;
  }
}

function runningEntry(): string | null {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  return script && new URL(script.src).pathname;
}

// A deploy replaces hashed chunks, so a long-lived tab can ask for a file that no longer exists.
// One reload per tab session fetches the new shell, so a chunk that is still missing cannot loop;
// the user's food diary survives the reload through IndexedDB. The reload also drops the service
// worker's cached shell, which is what keeps requesting the deleted chunks.
async function reloadOnceWhen(useful: (live: string) => boolean, reload?: () => void): Promise<void> {
  try {
    if (sessionStorage.getItem(RELOAD_FLAG)) return;
    const live = await liveEntry();
    // Several files can fail together; only the first to finish checking reloads.
    if (live === null || !useful(live) || sessionStorage.getItem(RELOAD_FLAG)) return;
    sessionStorage.setItem(RELOAD_FLAG, '1');
  } catch {
    return;
  }
  await reloadWithFreshShell(reload);
}

/// For a part of the page that can try its download again by itself: only a newer version needs a reload.
export const reloadOnceIfOutdated = (reload?: () => void): Promise<void> =>
  reloadOnceWhen(live => live !== runningEntry(), reload);

/// For the whole-page error screen, where a reload is also what clears a script the browser remembers
/// as failed. Without an answer it would only trade that screen for the browser's own.
export const reloadOnceIfReachable = (reload?: () => void): Promise<void> => reloadOnceWhen(() => true, reload);
