// STUB — to be replaced by the AI-features agent (A2). Keep the export names and signatures.
import type { ID } from '@/types';

/**
 * Fill in missing metadata (title if generic, emoji, subtitle, summary, tags, takeaways)
 * for documents such as imports and notes. Utility model, structured output, batched.
 */
export async function enrichDocs(
  docIds: ID[],
  opts?: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; overwrite?: boolean },
): Promise<void> {
  void docIds;
  void opts;
}
