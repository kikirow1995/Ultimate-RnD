/**
 * Telling storage problems apart from everything else that can go wrong. Dexie wraps the
 * browser's own error (`inner`) and lists the failures of a bulk write (`failures`), so the
 * whole chain is searched.
 */

/** 'full': the device has no room left. 'blocked': the browser isn't letting the app store anything. */
export type StorageProblem = 'full' | 'blocked';

const BLOCKED = new Set(['MissingAPIError', 'DatabaseClosedError', 'OpenFailedError', 'InvalidStateError', 'SecurityError']);

export function storageProblem(err: unknown): StorageProblem | undefined {
  const seen = new Set<unknown>();
  const queue: unknown[] = [err];
  let blocked = false;
  while (queue.length && seen.size < 50) {
    const e = queue.shift();
    if (typeof e !== 'object' || e === null || seen.has(e)) continue;
    seen.add(e);
    const { name, inner, failures } = e as { name?: unknown; inner?: unknown; failures?: unknown };
    if (name === 'QuotaExceededError') return 'full';
    if (typeof name === 'string' && BLOCKED.has(name)) blocked = true;
    queue.push(inner, ...(Array.isArray(failures) ? failures.slice(0, 5) : []));
  }
  return blocked ? 'blocked' : undefined;
}

/** What to tell people, in the same words wherever it happens. */
export const STORAGE_COPY: Record<StorageProblem, { title: string; message: string }> = {
  full: {
    title: 'This device is out of storage space',
    message: 'Nothing more can be saved until there is room. Back up in Settings › Data, then empty the Bin or free up space on this device, and try again.',
  },
  blocked: {
    title: 'This browser isn’t saving anything',
    message: 'It may be a private window, or site data may be turned off. Open the app in a normal window, or allow it to store data, and try again.',
  },
};
