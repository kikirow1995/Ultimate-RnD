/**
 * "Erase everything": delete every document, folder, version, chat and research record,
 * the settings and the API key from this device, then start again at the welcome screen.
 */
import { addressOf } from '@/app/location';
import { db } from '@/db/db';
import { ACTIVE_JOB_STATUSES } from '@/db/hooks';
import { clearAppStorage } from '@/lib/appStorage';
import { HOSTED } from '@/lib/hosted';
import { toast } from '@/stores/ui';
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

/** Stop running research first, so nothing keeps spending or writing while the data goes. */
async function stopResearch(): Promise<void> {
  try {
    const active = await db.jobs.where('status').anyOf(ACTIVE_JOB_STATUSES).primaryKeys();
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
  if (import.meta.env.MODE === 'claude') {
    try {
      await (await import('@/hosted/sync')).eraseAccount();
    } catch {
      throw new EraseError('The copy in your Claude account couldn’t be reached, so nothing was erased here. Check your connection and try again.');
    }
  }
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
  clearAppStorage('local');
  clearAppStorage('session');
  setAppBadge(0);
  try {
    const channel = new BroadcastChannel(DATA_CHANNEL);
    channel.postMessage({ type: 'erased' });
    channel.close();
  } catch {
    /* no BroadcastChannel: other windows notice on their next reload */
  }
  if (opts.reload === false) return;
  history.replaceState(null, '', addressOf('/welcome'));
  location.reload();
  // (An embedded page may not be allowed to reload itself.)
  if (HOSTED) setTimeout(() => toast({ title: 'Everything is erased', description: 'Reload the page to start again.', duration: 0 }), 3000);
}
