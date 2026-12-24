import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reloadOnceIfOutdated, reloadOnceIfReachable, reloadWithFreshShell } from './freshShell';

const shell = (entry: string) => `<!doctype html><script src="/theme-boot.js"></script><script type="module" crossorigin src="${entry}"></script>`;
const answer = (body: string, status = 200) => vi.fn(async () => new Response(body, { status }));

function stubPage(online: boolean) {
  const saved = new Map<string, string>();
  vi.stubGlobal('navigator', { onLine: online });
  vi.stubGlobal('document', { querySelector: () => ({ src: 'https://nutrition.test/assets/index-current.js' }) });
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
}

beforeEach(() => stubPage(true));
afterEach(() => vi.unstubAllGlobals());

describe('reloadWithFreshShell', () => {
  it('calls reload after clearing caches or settling limit', async () => {
    const reload = vi.fn();
    await reloadWithFreshShell(reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps the offline copy of the app while there is no connection', async () => {
    const remove = vi.fn(async () => true);
    vi.stubGlobal('caches', { keys: async () => ['nutrition-app-assets-1'], delete: remove });
    await reloadWithFreshShell(vi.fn());
    expect(remove).toHaveBeenCalledTimes(1);
    vi.stubGlobal('navigator', { onLine: false });
    const reload = vi.fn();
    await reloadWithFreshShell(reload);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('reloading by itself', () => {
  const reloads = async (run: (reload: () => void) => Promise<void>, fetcher: ReturnType<typeof vi.fn>) => {
    stubPage(true);
    vi.stubGlobal('fetch', fetcher);
    const reload = vi.fn();
    await run(reload);
    return reload.mock.calls.length;
  };

  it('replaces an outdated page, and a current one only from the whole-page error screen', async () => {
    const newer = answer(shell('/assets/index-newer.js'));
    const current = answer(shell('/assets/index-current.js'));
    expect(await reloads(reloadOnceIfOutdated, newer)).toBe(1);
    expect(await reloads(reloadOnceIfOutdated, current)).toBe(0);
    expect(await reloads(reloadOnceIfReachable, newer)).toBe(1);
    expect(await reloads(reloadOnceIfReachable, current)).toBe(1);
  });

  it.each([
    ['no answer', vi.fn(async () => { throw new TypeError('Failed to fetch'); })],
    ['a server error', answer(shell('/assets/index-newer.js'), 503)],
    ['another page', answer('<html>Sign in to this network</html>')],
  ])('never reloads on %s', async (_name, fetcher) => {
    expect(await reloads(reloadOnceIfOutdated, fetcher)).toBe(0);
    expect(await reloads(reloadOnceIfReachable, fetcher)).toBe(0);
  });

  it('reloads once per tab however many files are missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(shell('/assets/index-newer.js'))));
    const reload = vi.fn();
    await Promise.all([reloadOnceIfOutdated(reload), reloadOnceIfOutdated(reload)]);
    await reloadOnceIfReachable(reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
