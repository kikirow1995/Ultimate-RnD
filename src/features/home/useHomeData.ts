import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMonthSpend } from '@/ai/usage';
import { db } from '@/db/db';
import { useActiveJobs, useAllDocs, useFolders, useJobs, useUnseenFinishedJobs } from '@/db/hooks';
import { folderPathLabel } from '@/db/repo';
import { SAMPLE_TAG } from '@/lib/sampleTag';
import { useSettings } from '@/stores/settings';
import type { DocSummary } from '@/types';
import { finishedJobs, homeDocSections, libraryStats, topFolders, unfiledDocs } from './logic';

/** Everything the home screen shows, live from IndexedDB. `ready` is false until it has loaded. */
export function useHomeData() {
  const docs = useAllDocs();
  const folders = useFolders();
  const active = useActiveJobs();
  const unseen = useUnseenFinishedJobs();
  const jobs = useJobs(12);
  const runs = useLiveQuery(() => db.jobs.count(), []);
  const spend = useMonthSpend();
  const budget = useSettings((s) => s.monthlyBudgetUsd);

  const derived = useMemo(() => {
    if (!docs || !folders) return null;
    const paths = new Map<string, string>();
    const pathOf = (doc: DocSummary) => {
      let p = paths.get(doc.folderId);
      if (p === undefined) {
        p = folderPathLabel(doc.folderId, folders);
        paths.set(doc.folderId, p);
      }
      return p;
    };
    return {
      sections: homeDocSections(docs),
      /** The person's own documents: the built-in sample doesn't count. */
      own: docs.filter((d) => !d.tags.includes(SAMPLE_TAG)).length,
      unfiled: unfiledDocs(docs),
      stats: libraryStats(docs),
      folders: topFolders(folders, docs),
      pathOf,
    };
  }, [docs, folders]);

  return {
    ready: derived !== null,
    docCount: docs?.length ?? 0,
    folderCount: folders?.filter((f) => !f.deletedAt).length ?? 0,
    derived,
    running: (active ?? []).filter((j) => j.status !== 'interrupted'),
    active: active ?? [],
    unseen: unseen ?? [],
    recentRuns: finishedJobs(jobs ?? [], 4),
    runs,
    spend,
    budget,
  };
}
