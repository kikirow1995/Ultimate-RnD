/**
 * Unsaved editor text, kept on this device while there is any, so it survives a crash, a closed
 * tab, or the document being deleted in another tab. It is offered back next time and cleared
 * when the person saves or discards it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ID } from '@/types';

export interface Draft {
  title: string;
  content: string;
  at: number;
}

const PREFIX = 'urnd-doc-draft:';
const key = (docId: ID) => `${PREFIX}${docId}`;
const SAVE_AFTER_MS = 800;
/** Drafts of documents that no longer exist are offered back for this long. */
const ORPHAN_DAYS = 7;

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

function writeDraft(docId: ID, text: Pick<Draft, 'title' | 'content'>): void {
  try {
    localStorage.setItem(key(docId), JSON.stringify({ title: text.title, content: text.content, at: Date.now() } satisfies Draft));
  } catch {
    /* storage full or unavailable: the editor still works */
  }
}

/** Forget the draft: it was saved or discarded, or its document deleted for good. */
export function clearDraft(docId: ID): void {
  try {
    localStorage.removeItem(key(docId));
  } catch {
    /* storage unavailable */
  }
}

/** Remove what is left of documents deleted for good (after a grace period in which it is offered back). */
export async function pruneDrafts(exists: (ids: ID[]) => Promise<ReadonlySet<ID>>, now = Date.now()): Promise<void> {
  try {
    const ids = Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .map((k) => k.slice(PREFIX.length));
    if (!ids.length) return;
    const live = await exists(ids);
    for (const id of ids) {
      const draft = readDraft(id);
      if (!draft || (!live.has(id) && now - draft.at > ORPHAN_DAYS * 86_400_000)) clearDraft(id);
    }
  } catch {
    /* storage unavailable */
  }
}

/** The draft left for a document, looked up again whenever `look` changes, and a way to discard it. */
export function useStoredDraft(docId: ID, look?: unknown): [Draft | null, () => void] {
  const [draft, setDraft] = useState<Draft | null>(null);
  useLayoutEffect(() => setDraft(readDraft(docId)), [docId, look]);
  const discard = useCallback(() => {
    clearDraft(docId);
    setDraft(null);
  }, [docId]);
  return [draft, discard];
}

/** Keeps the draft up to date while `dirty`. `clear` drops it; `finish` also stops keeping one. */
export function useDraft(docId: ID, title: string, content: string, dirty: boolean): { clear: () => void; finish: () => void } {
  const unsaved = useRef<Pick<Draft, 'title' | 'content'> | null>(null);
  const finished = useRef(false);

  useEffect(() => {
    unsaved.current = dirty && !finished.current ? { title, content } : null;
    if (!unsaved.current) return;
    const t = window.setTimeout(() => {
      if (unsaved.current) writeDraft(docId, unsaved.current);
    }, SAVE_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [docId, title, content, dirty]);

  // The last words typed must not depend on that timer: the page may close, or the document
  // may be deleted in another tab, which takes the editor away. (A layout effect, so what
  // replaces the editor can already read them: see useStoredDraft.)
  useLayoutEffect(() => {
    const flush = () => {
      if (unsaved.current) writeDraft(docId, unsaved.current);
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [docId]);

  const [controls] = useState(() => {
    const clear = () => {
      unsaved.current = null;
      clearDraft(docId);
    };
    return {
      clear,
      finish: () => {
        finished.current = true;
        clear();
      },
    };
  });
  return controls;
}
