/**
 * The state of the Markdown editor: what is being written, what it started from, and what to
 * do when the stored document changes underneath it. Pure, so every crossing of events can
 * be tested.
 */
import type { DocText } from '@/db/repo';
import { mergeText } from './mergeText';

/** Saving often within this time keeps one version, not one for each save. */
const VERSION_EVERY_MS = 10 * 60_000;

export interface EditorState {
  text: DocText;
  /** The stored text the edit is based on, and when it was stored. */
  base: DocText;
  at: number;
  /** The document changed elsewhere in the same place: the person chooses. */
  theirs: (DocText & { at: number }) | null;
  /** Text added at the end elsewhere was brought into this edit (counts up, for telling the person). */
  merges: number;
  /** When a version was last kept in this session. */
  keptAt: number;
  /** The next save replaces newer text on purpose: always keep a version of it. */
  replacing: boolean;
}

export type EditorEvent =
  | { type: 'edit'; patch: Partial<DocText> }
  /** The stored document, seen live or found by a save. */
  | { type: 'stored'; text: DocText; at: number }
  | { type: 'saved'; text: DocText; at: number; kept: boolean }
  | { type: 'keepMine' }
  | { type: 'useTheirs' };

export function openEditor(doc: DocText & { updatedAt: number }, draft?: DocText | null): EditorState {
  const base = { title: doc.title, content: doc.content };
  return {
    base,
    at: doc.updatedAt,
    text: draft ? { title: draft.title, content: draft.content } : base,
    theirs: null,
    merges: 0,
    keptAt: 0,
    replacing: false,
  };
}

const same = (a: DocText, b: DocText) => a.title === b.title && a.content === b.content;

export const isDirty = (s: EditorState): boolean => !same(s.text, s.base);

/** Name for the version the next save should keep, if it should keep one. */
export function versionReason(s: EditorState, now: number): string | undefined {
  if (s.replacing) return 'Before your edits replaced newer text';
  return now - s.keptAt > VERSION_EVERY_MS ? 'Before manual edit' : undefined;
}

export function editorReducer(s: EditorState, e: EditorEvent): EditorState {
  switch (e.type) {
    case 'edit':
      return { ...s, text: { ...s.text, ...e.patch } };
    case 'stored': {
      // A late look at the document from before our own last save.
      if (e.at < s.at) return s;
      if (same(e.text, s.base)) return { ...s, at: e.at, theirs: null };
      const { text, conflict } = mergeText(s.base, s.text, e.text);
      if (conflict) return { ...s, theirs: { ...e.text, at: e.at } };
      const added = s.text.content !== s.base.content && text.content !== s.text.content;
      return { ...s, text, base: e.text, at: e.at, theirs: null, merges: s.merges + (added ? 1 : 0) };
    }
    case 'saved':
      return {
        ...s,
        base: e.text,
        at: e.at,
        theirs: null,
        // A blank or padded title was tidied for saving; anything typed since stays.
        text: { ...s.text, title: s.text.title.trim() === e.text.title || !s.text.title.trim() ? e.text.title : s.text.title },
        keptAt: e.kept ? e.at : s.keptAt,
        replacing: false,
      };
    case 'keepMine':
      return s.theirs ? { ...s, base: { title: s.theirs.title, content: s.theirs.content }, at: s.theirs.at, theirs: null, replacing: true } : s;
    case 'useTheirs': {
      if (!s.theirs) return s;
      const theirs = { title: s.theirs.title, content: s.theirs.content };
      return { ...s, text: theirs, base: theirs, at: s.theirs.at, theirs: null };
    }
  }
}
