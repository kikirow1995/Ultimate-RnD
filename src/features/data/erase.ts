/**
 * "Erase everything": delete every document, folder, version, chat and research record,
 * the settings and the API key from this device, then start again at the welcome screen.
 */
import { db } from '@/db/db';
import { ACTIVE_JOB_STATUSES } from '@/db/hooks';
import { clearApiKey } from '@/stores/apiKey';
import { DATA_CHANNEL } from '@/pwa/messages';
import { setAppBadge } from '@/pwa/system';

/** What the person types to confirm. */
export const ERASE_WORD = 'ERASE';


export class EraseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EraseError';
  }
}

const within = <T>(p: Promise<T>, ms: number): Promise<T | 'timeout'> =>
  Promise.race([p, new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), ms))]);

function clearAppStorage(storage: Storage | undefined): void {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith('urnd')) keys.push(k);
    }
    keys.forEach((k) => storage.removeItem(k));
  } catch {
    /* storage unavailable */
  }
}

/** Stop running research first, so nothing keeps spending or writing while the data goes. */
async function stopResearch(): Promise<void> {
  try {
    const active = await db.jobs.filter((j) => (ACTIVE_JOB_STATUSES as readonly string[]).includes(j.status)).primaryKeys();
    if (!active.length) return;
    const { cancelJob } = await import('@/ai/jobs');
    await within(Promise.allSettled(active.map((id) => cancelJob(id))), 2500);
  } catch {
    /* best effort: the reload below ends any request still running */
  }
}

/**
 * Delete everything this app keeps on the device, then reload into onboarding.
 * Throws EraseError (with nothing deleted) if the database can't be removed.
 */
export async function eraseEverything(opts: { reload?: boolean } = {}): Promise<void> {
  await stopResearch();
  let result: unknown;
  try {
    result = await within(db.delete(), 6000);
  } catch {
    try {
      await db.open();
    } catch {
      /* reported below */
    }
    throw new EraseError('Your library couldn’t be erased. Close the app in other tabs or windows, then try again.');
  }
  // 'timeout': another window is holding the database open. The browser finishes the deletion
  // as soon as that window lets go (it is told to), so carry on.
  void result;

  clearApiKey();
  clearAppStorage(typeof localStorage !== 'undefined' ? localStorage : undefined);
  clearAppStorage(typeof sessionStorage !== 'undefined' ? sessionStorage : undefined);
  setAppBadge(0);
  try {
    const channel = new BroadcastChannel(DATA_CHANNEL);
    channel.postMessage({ type: 'erased' });
    channel.close();
  } catch {
    /* no BroadcastChannel: other windows notice on their next reload */
  }
  if (opts.reload === false) return;
  history.replaceState(null, '', `${location.pathname}${location.search}#/welcome`);
  location.reload();
}
