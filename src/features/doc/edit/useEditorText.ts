import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { saveDocText, snapshotVersion, type DocText } from '@/db/repo';
import { STORAGE_COPY, storageProblem } from '@/db/errors';
import { toast } from '@/stores/ui';
import type { Doc } from '@/types';
import { editorReducer, isDirty, openEditor, versionReason } from '../logic/editorText';
import { mergeText } from '../logic/mergeText';

export type SaveOutcome = 'saved' | 'conflict' | 'gone' | 'failed' | 'busy';

/**
 * The text in the Markdown editor and how it is saved. The document can change while someone
 * writes (another tab, follow-up research): untouched text follows it, sections added at the
 * end are taken in, and a real clash is left for the person to decide. Nothing newer is ever
 * overwritten without a version of it being kept.
 */
export function useEditorText(doc: Doc, draft: DocText | null) {
  const [state, dispatch] = useReducer(editorReducer, null, () => openEditor(doc, draft));
  const [saving, setSaving] = useState(false);
  const latest = useRef(state);
  const busy = useRef(false);
  useLayoutEffect(() => {
    latest.current = state;
  }, [state]);

  useEffect(() => {
    dispatch({ type: 'stored', text: { title: doc.title, content: doc.content }, at: doc.updatedAt });
  }, [doc.title, doc.content, doc.updatedAt]);

  useEffect(() => {
    if (state.merges) toast({ title: 'New text was added at the end', description: 'It arrived while you were editing. What you wrote is unchanged.' });
  }, [state.merges]);

  const edit = useCallback((patch: Partial<DocText>) => dispatch({ type: 'edit', patch }), []);

  const save = useCallback(async (): Promise<SaveOutcome> => {
    if (busy.current) return 'busy';
    busy.current = true;
    setSaving(true);
    try {
      const s = latest.current;
      let base = s.base;
      let next: DocText = { title: s.text.title.trim() || base.title || 'Untitled', content: s.text.content };
      const keep = versionReason(s, Date.now());
      for (;;) {
        const r = await saveDocText(doc.id, base, next, keep);
        if (r.state === 'gone') return 'gone';
        if (r.state === 'saved') {
          dispatch({ type: 'saved', text: r.text, at: r.updatedAt, kept: !!keep });
          return 'saved';
        }
        // It changed a moment ago, before this page heard about it.
        dispatch({ type: 'stored', text: r.text, at: r.updatedAt });
        const merged = mergeText(base, next, r.text);
        if (merged.conflict) return 'conflict';
        base = r.text;
        next = merged.text;
      }
    } catch (err) {
      const problem = storageProblem(err);
      const copy = problem && STORAGE_COPY[problem];
      toast({ title: copy ? copy.title : 'Couldn’t save', description: `${copy ? `${copy.message} ` : ''}Your text is still here.`, tone: 'danger' });
      return 'failed';
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }, [doc.id]);

  const keepMine = useCallback(() => dispatch({ type: 'keepMine' }), []);
  const takeTheirs = useCallback(() => {
    const mine = latest.current.text;
    dispatch({ type: 'useTheirs' });
    void snapshotVersion(doc.id, 'Your edits, set aside', mine).catch(() => {});
  }, [doc.id]);

  return { title: state.text.title, content: state.text.content, base: state.base, dirty: isDirty(state), conflict: !!state.theirs, saving, edit, save, keepMine, takeTheirs };
}
