/** Saving an AI edit, and taking it back. */
import { db } from '@/db/db';
import { snapshotVersion, updateDoc } from '@/db/repo';
import type { ID } from '@/types';
import { contentToApply, type EditResult } from '../logic/applyEdit';

export interface AppliedEdit {
  before: string;
  after: string;
}

/**
 * Save the edit into the document as it is stored now, keeping a version of the text it
 * replaces. Resolves null when the document has been deleted meanwhile.
 */
export async function applyEdit(docId: ID, result: EditResult, reason: string): Promise<AppliedEdit | null> {
  return db.transaction('rw', [db.docs, db.versions], async () => {
    const now = await db.docs.get(docId);
    if (!now || now.deletedAt) return null;
    const { content } = contentToApply(result, now.content);
    await snapshotVersion(docId, reason);
    await updateDoc(docId, { content });
    return { before: now.content, after: content };
  });
}

/** Put the text back, unless something newer has been written since. Resolves whether it did. */
export async function undoEdit(docId: ID, edit: AppliedEdit): Promise<boolean> {
  return db.transaction('rw', [db.docs], async () => {
    const now = await db.docs.get(docId);
    if (!now || now.deletedAt || now.content !== edit.after) return false;
    await updateDoc(docId, { content: edit.before });
    return true;
  });
}
