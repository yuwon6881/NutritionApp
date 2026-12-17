/**
 * A small in-memory IndexedDB for unit tests. Like the real one it runs transactions one after another,
 * returns keys in order, and rolls an aborted transaction back.
 */
export function memoryDatabase(names: string[]) {
  const stores = new Map(names.map(name => [name, new Map<string, unknown>()]));
  let previous: Promise<void> = Promise.resolve();

  function transaction(selected: string | string[]) {
    const chosen = typeof selected === 'string' ? [selected] : selected;
    const requests: (() => void)[] = [];
    let aborted = false;
    const tx = {
      error: null as unknown,
      oncomplete: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onabort: null as (() => void) | null,
      abort: () => { aborted = true; },
      objectStore(name: string) {
        const request = <T>(work: () => T) => {
          const result = { result: undefined as T | undefined, onsuccess: null as (() => void) | null, onerror: null };
          requests.push(() => { result.result = work(); result.onsuccess?.(); });
          return result;
        };
        const rows = () => stores.get(name)!;
        return {
          get: (key: string) => request(() => structuredClone(rows().get(key))),
          getAllKeys: () => request(() => [...rows().keys()].sort()),
          put: (value: unknown, key: string) => { const copy = structuredClone(value); return request(() => { rows().set(key, copy); }); },
          delete: (key: string) => request(() => { rows().delete(key); }),
        };
      },
    };
    previous = previous.then(async () => {
      await Promise.resolve();
      const before = new Map(chosen.map(name => [name, new Map(stores.get(name)!)]));
      while (requests.length && !aborted) { requests.shift()!(); await Promise.resolve(); }
      if (aborted) {
        for (const [name, rows] of before) stores.set(name, rows);
        tx.onabort?.();
      } else tx.oncomplete?.();
    });
    return tx;
  }

  const db = { transaction, close: () => {}, onversionchange: null } as unknown as IDBDatabase;
  const factory = {
    open: () => {
      const request = { result: db, onsuccess: null as (() => void) | null };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    },
  } as unknown as IDBFactory;
  return { db, factory, rows: (name: string) => stores.get(name)! };
}
