import { useActiveJobs } from '@/db/hooks';
import { isUpdate } from '@/lib/updating';
import type { ID } from '@/types';

/** True while a run is bringing this document up to date, or is paused half way: then there is no use in offering another. */
export function useUpdating(docId: ID): boolean {
  return !!useActiveJobs()?.some((job) => job.request.append?.docId === docId && isUpdate(job));
}
