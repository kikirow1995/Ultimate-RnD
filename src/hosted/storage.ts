/**
 * Where the library lives inside Claude. Usually that is this browser's database, as on the app's
 * own site. Some browsers give an embedded page none; then the library is held in memory while
 * the page is open, and its copy in the account is what lasts.
 */
let inMemory = false;

/** Nothing on this device lasts longer than the open page. */
export const isMemoryOnly = (): boolean => inMemory;

function databaseWorks(): Promise<boolean> {
  return new Promise((resolve) => {
    // (A browser that never answers counts as one that can't.)
    const timer = setTimeout(() => resolve(false), 4000);
    const done = (ok: boolean) => {
      clearTimeout(timer);
      resolve(ok);
    };
    try {
      const req = window.indexedDB.open('urnd-probe', 1);
      req.onerror = (e) => {
        e.preventDefault();
        done(false);
      };
      req.onsuccess = () => {
        req.result.close();
        window.indexedDB.deleteDatabase('urnd-probe');
        done(true);
      };
    } catch {
      done(false);
    }
  });
}

/** Call before anything loads Dexie, which looks for the database once. */
export async function prepareStorage(): Promise<void> {
  if (await databaseWorks()) return;
  inMemory = true;
  const { indexedDB, IDBKeyRange } = await import('fake-indexeddb');
  for (const [name, value] of Object.entries({ indexedDB, IDBKeyRange })) Object.defineProperty(window, name, { value, configurable: true, writable: true });
}
