/** What the app does once each time it opens, besides drawing the screen. */
import { refreshModelsIfOld } from '@/ai/modelUpdates';
import { db, requestPersistentStorage } from '@/db/db';
import { storageProblem } from '@/db/errors';
import { ACTIVE_JOB_STATUSES } from '@/db/hooks';
import { existingDocIds } from '@/db/repo';
import { pruneDrafts } from '@/features/doc/edit/useDraft';
import { HOSTED } from '@/lib/hosted';
import { sleep } from '@/lib/utils';
import { useUI } from '@/stores/ui';

/** Small jobs that can wait until the first screen is up. */
const SETTLE_MS = 4000;

export async function runStartupTasks(): Promise<void> {
  if (!(await openLibrary())) return;
  if (import.meta.env.MODE === 'claude') void import('@/hosted/sync').then((m) => m.startSync());
  // Resume or mark research that was running when the app was last closed. Usually there is none,
  // and the research engine (with the AI SDK) stays unloaded until it's needed.
  if (await db.jobs.where('status').anyOf(ACTIVE_JOB_STATUSES).count()) void import('@/ai/jobs').then((m) => m.initJobRunner());

  await sleep(SETTLE_MS);
  // Ask the browser not to clear the library when space runs low. Only once there is something to
  // keep: Firefox asks the person, and that question should make sense to them.
  if (!HOSTED && (await db.docs.count())) void requestPersistentStorage();
  void pruneDrafts(existingDocIds);
  void refreshModelsIfOld();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshModelsIfOld();
  });
}

/**
 * Open the database, or say plainly that the app can't work here: it would look fine otherwise,
 * and keep nothing.
 */
export async function openLibrary(retryAfter = 500): Promise<boolean> {
  for (let attempt = 1; ; attempt++) {
    try {
      await db.open();
      return true;
    } catch (err) {
      const problem = storageProblem(err);
      // Safari now and then fails to open a database just after it starts, and works a moment later.
      if (!problem && attempt < 3) {
        await sleep(retryAfter * attempt);
        continue;
      }
      console.error('[db] could not open the library', err);
      useUI.setState({ openProblem: problem ?? 'failed' });
      return false;
    }
  }
}
