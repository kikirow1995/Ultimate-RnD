import { useEffect } from 'react';
import type { ID } from '@/types';

export interface Draft {
  title: string;
  content: string;
  at: number;
}

const key = (docId: ID) => `urnd-doc-draft:${docId}`;
const SAVE_AFTER_MS = 800;

export function readDraft(docId: ID): Draft | null {
  try {
    const raw = localStorage.getItem(key(docId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Draft>;
    return typeof d.title === 'string' && typeof d.content === 'string' && typeof d.at === 'number' ? (d as Draft) : null;
  } catch {
    return null;
  }
}

export function clearDraft(docId: ID): void {
  try {
    localStorage.removeItem(key(docId));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Unsaved editor text survives a crash or a closed tab: it is kept on this device while there
 * are unsaved changes, offered back next time, and cleared on save or discard.
 */
export function useDraft(docId: ID, title: string, content: string, dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(key(docId), JSON.stringify({ title, content, at: Date.now() } satisfies Draft));
      } catch {
        /* storage full or unavailable: the editor still works */
      }
    }, SAVE_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [docId, title, content, dirty]);
}
