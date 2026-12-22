/** Saving an AI edit or an answer from Ask, and taking it back. */
import { db } from '@/db/db';
import { snapshotVersion, updateDoc } from '@/db/repo';
import { toast } from '@/stores/ui';
import type { ChatMessage, ID, Source } from '@/types';
import { withAnswer } from '../logic/addAnswer';
import { contentToApply, type EditResult } from '../logic/applyEdit';

export interface AppliedEdit {
  before: string;
  after: string;
  /** The source list there was, when the edit added to it. */
  sources?: Source[];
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

/** Add an answer as the last section, keeping a version of the text without it. Resolves null when the document has been deleted meanwhile. */
export async function addAnswer(docId: ID, answer: ChatMessage, question?: string): Promise<AppliedEdit | null> {
  return db.transaction('rw', [db.docs, db.versions], async () => {
    const now = await db.docs.get(docId);
    if (!now || now.deletedAt) return null;
    const { content, sources } = withAnswer(now, answer, question);
    await snapshotVersion(docId, 'Before adding an answer');
    await updateDoc(docId, { content, sources });
    return { before: now.content, after: content, sources: now.sources };
  });
}

/** Put the text back, unless something newer has been written since. Resolves whether it did. */
export async function undoEdit(docId: ID, edit: AppliedEdit): Promise<boolean> {
  return db.transaction('rw', [db.docs], async () => {
    const now = await db.docs.get(docId);
    if (!now || now.deletedAt || now.content !== edit.after) return false;
    await updateDoc(docId, { content: edit.before, ...(edit.sources ? { sources: edit.sources } : {}) });
    return true;
  });
}

/** "Undo" after an edit, saying how it went. */
export async function undoWithToast(docId: ID, edit: AppliedEdit): Promise<void> {
  try {
    toast(
      (await undoEdit(docId, edit))
        ? { title: 'Edit undone' }
        : { title: 'Not undone', description: 'The document has changed since. The text from before the edit is in Versions.', tone: 'warning' },
    );
  } catch {
    toast({ title: 'Couldn’t undo the edit', description: 'The text from before it is in Versions.', tone: 'danger' });
  }
}
