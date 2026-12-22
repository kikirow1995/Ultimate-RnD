import { db } from '@/db/db';
import { SAMPLE_DOC, addSampleDocument } from '@/lib/sample';
import { SAMPLE_TAG } from '@/lib/sampleTag';
import type { Doc } from '@/types';

/** The sample document if it is already in the library (and not in the trash); otherwise a new copy. */
export async function openOrAddSample(): Promise<{ doc: Doc; created: boolean }> {
  const existing = await db.docs
    .where('tags')
    .equals(SAMPLE_TAG)
    .filter((d) => !d.deletedAt && d.title === SAMPLE_DOC.title)
    .first();
  if (existing) return { doc: existing, created: false };
  return { doc: await addSampleDocument(), created: true };
}
