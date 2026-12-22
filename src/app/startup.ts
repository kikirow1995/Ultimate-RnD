/** What the app does once each time it opens, besides drawing the screen. */
import { requestPersistentStorage } from '@/db/db';
import { existingDocIds } from '@/db/repo';
import { pruneDrafts } from '@/features/doc/edit/useDraft';

export function runStartupTasks(): void {
  // Resume or mark research that was running when the app was last closed.
  // (Loaded on demand so the AI SDK stays out of the first paint.)
  void import('@/ai/jobs').then((m) => m.initJobRunner());
  // Ask the browser not to evict the library under storage pressure.
  void requestPersistentStorage();
  void pruneDrafts(existingDocIds);
}
