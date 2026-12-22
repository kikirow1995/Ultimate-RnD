/**
 * How safe the library is on this device: whether the browser may delete it by itself, and how
 * long ago it was backed up.
 */
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { kvGet } from '@/db/db';

/** Key in the kv table holding the time of the last backup (ms). */
export const LAST_BACKUP_KEY = 'data.lastBackupAt';

const DAY = 24 * 60 * 60 * 1000;

/** Time for another backup: after a month, or a week where the browser hasn't agreed to keep the library. */
export function backupDue(lastBackup: number, persisted: boolean, now = Date.now()): boolean {
  return now - lastBackup > (persisted ? 30 : 7) * DAY;
}

/** Whether the browser has agreed not to clear this app's data (undefined while asking it). */
export function usePersisted(): boolean | undefined {
  const [persisted, setPersisted] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const ask = navigator.storage?.persisted?.() ?? Promise.resolve(false);
    ask.catch(() => false).then((v) => live && setPersisted(v));
    return () => {
      live = false;
    };
  }, []);
  return persisted;
}

/** When the library was last backed up on this device: 0 = never, undefined while loading. */
export function useLastBackup(): number | undefined {
  return useLiveQuery(async () => (await kvGet<number>(LAST_BACKUP_KEY)) ?? 0, []);
}
