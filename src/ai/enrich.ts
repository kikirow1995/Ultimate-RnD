/** Fill in missing document metadata with Claude (imports, notes, documents to organise). */
import type { ID } from '@/types';
import { runEnrichment } from './features/enrich/run';

/**
 * Fill in missing metadata (title if generic, emoji, subtitle, summary, tags, takeaways)
 * for documents such as imports and notes. Utility model, structured output, batched.
 * Saved without changing the documents' "updated" time. Resolves when at least some
 * documents were done; rejects if it was stopped, or if every batch failed.
 */
export async function enrichDocs(
  docIds: ID[],
  opts?: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; overwrite?: boolean },
): Promise<void> {
  const outcome = await runEnrichment(docIds, opts);
  if (outcome.error && !outcome.updated) throw outcome.error;
}
