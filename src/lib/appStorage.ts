/**
 * The browser's small key-value stores (localStorage, sessionStorage). Reading either property
 * can throw where site data is blocked, so everything here copes with having none.
 */

/** Every entry the app keeps there starts with this. */
const PREFIX = 'urnd';

export function webStorage(kind: 'local' | 'session'): Storage | undefined {
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** Remove every entry of the app from one of them. */
export function clearAppStorage(kind: 'local' | 'session'): void {
  const storage = webStorage(kind);
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
  } catch {
    /* storage unavailable */
  }
}
