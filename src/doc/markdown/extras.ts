/**
 * KaTeX (maths) and highlight.js (code) are loaded on demand: most documents need
 * neither, so they stay out of the reading path until a document actually contains
 * maths or a code block with a language.
 *
 * Each rehype transformer is created once and shared by every Markdown instance
 * (rehype-highlight otherwise rebuilds its grammar registry on every render).
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { Root } from 'hast';
import type { Pluggable, Transformer } from 'unified';
import { BLOCK_LANGS } from '../spec';

interface Extras {
  katex: Pluggable | null;
  highlight: Pluggable | null;
}

let extras: Extras = { katex: null, highlight: null };
const listeners = new Set<() => void>();
let katexLoading: Promise<void> | null = null;
let highlightLoading: Promise<void> | null = null;

function publish(patch: Partial<Extras>) {
  extras = { ...extras, ...patch };
  listeners.forEach((l) => l());
}

/** Shared plugin wrapper: unified calls the attacher, which hands back the shared transformer. */
const shared =
  (transformer: Transformer<Root, Root>): Pluggable =>
  () =>
    transformer;

export function loadKatex(): Promise<void> {
  katexLoading ??= Promise.all([import('rehype-katex'), import('katex/dist/katex.min.css')])
    .then(([m]) => {
      publish({
        katex: shared(m.default({ strict: 'ignore', errorColor: 'currentColor', trust: false, maxExpand: 500, maxSize: 20 })),
      });
    })
    .catch((err: unknown) => {
      katexLoading = null;
      console.warn('[doc] maths renderer failed to load', err);
    });
  return katexLoading;
}

export function loadHighlight(): Promise<void> {
  highlightLoading ??= import('rehype-highlight')
    .then((m) => {
      publish({
        highlight: shared(m.default({ detect: false, plainText: [...BLOCK_LANGS, 'math', 'text', 'txt', 'plain', 'plaintext'] })),
      });
    })
    .catch((err: unknown) => {
      highlightLoading = null;
      console.warn('[doc] code highlighter failed to load', err);
    });
  return highlightLoading;
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const snapshot = () => extras;

/** The maths / highlighting rehype plugins, loading them when `math` / `code` is needed. */
export function useMarkdownExtras(math: boolean, code: boolean): Extras {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (math && !current.katex) void loadKatex();
    if (code && !current.highlight) void loadHighlight();
  }, [math, code, current.katex, current.highlight]);
  return current;
}
