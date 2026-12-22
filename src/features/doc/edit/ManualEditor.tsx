import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'wouter';
import { motion } from 'motion/react';
import { Eye, FileClock, PenLine, TriangleAlert, X } from 'lucide-react';
import { Button, IconButton, Segmented } from '@/components/ui';
import { DocRenderer } from '@/doc/DocRenderer';
import { paths } from '@/app/paths';
import { deleteDocsForever } from '@/db/repo';
import { useIsDesktop } from '@/lib/hooks';
import { countWords } from '@/lib/utils';
import { confirmDialog, toast } from '@/stores/ui';
import type { Doc } from '@/types';
import { useDocUI } from '../DocUIContext';
import { prefersReducedMotion } from '../lib/dom';
import { timeAgoInline } from '../lib/when';
import { bold, EditorToolbar, italic, link, type EditAction } from './EditorToolbar';
import { applyToTextarea, readState } from './textareaEdit';
import { readDraft, useDraft, type Draft } from './useDraft';
import { useEditorText } from './useEditorText';

type View = 'write' | 'preview';

/** What Tab can reach. Not tabindex="-1": e.g. the other options of a quiz question (one tab stop). */
const FOCUSABLE = ['button:not([disabled])', '[href]', 'input:not([disabled])', 'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]']
  .map((s) => `${s}:not([tabindex="-1"])`)
  .join(', ');

/**
 * Full-screen Markdown editor: title, formatting toolbar, live preview (side by side on
 * desktop, a toggle on phones). Saving keeps a version of the previous text; unsaved
 * changes are guarded and kept as a draft on this device. `restore` opens on that draft.
 */
export function ManualEditor({ doc, restore = false, onClose }: { doc: Doc; restore?: boolean; onClose: () => void }) {
  const ui = useDocUI();
  const [, navigate] = useLocation();
  const isDesktop = useIsDesktop();
  const [opened] = useState({ title: doc.title, content: doc.content });
  const [found] = useState(() => {
    const d = readDraft(doc.id);
    return d && (d.content !== doc.content || d.title !== doc.title) ? d : null;
  });
  const [draft, setDraft] = useState<Draft | null>(restore ? null : found);
  const { title, content, base, dirty, conflict, saving, edit, save: store, keepMine, takeTheirs } = useEditorText(doc, restore ? found : null);
  const [view, setView] = useState<View>('write');
  const root = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const conflictRef = useRef<HTMLDivElement>(null);
  const kept = useDraft(doc.id, title, content, dirty);

  // Text that arrives from elsewhere must not move the cursor of someone who is typing.
  const caret = useRef<{ start: number; end: number; top: number } | null>(null);
  const typed = useRef(content);
  useLayoutEffect(() => {
    const el = area.current;
    const at = caret.current;
    if (el && at && typed.current !== content && document.activeElement === el) {
      el.setSelectionRange(Math.min(at.start, content.length), Math.min(at.end, content.length));
      el.scrollTop = at.top;
    }
    typed.current = content;
  }, [content]);
  const noteCaret = () => {
    const el = area.current;
    if (el) caret.current = { start: el.selectionStart, end: el.selectionEnd, top: el.scrollTop };
  };

  // A new note starts on its title; otherwise on the text. Focus is in the editor from the
  // first frame (so Escape and ⌘S work at once) and goes back where it was on close.
  const focusTitle = ui.newNote && !opened.content;
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.current?.focus({ preventScroll: true });
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (focusTitle) {
        titleRef.current?.focus();
        titleRef.current?.select();
      } else area.current?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(t);
  }, [focusTitle]);

  // Lock the page behind the editor, and warn before the tab closes with unsaved changes.
  useEffect(() => {
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => {
      html.style.overflow = before;
    };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const act = useCallback((action: EditAction) => {
    const el = area.current;
    if (el) applyToTextarea(el, action(readState(el)));
  }, []);

  const save = async (close: boolean) => {
    const outcome = await store();
    if (outcome === 'saved') {
      kept.clear();
      if (!close) return;
      kept.finish();
      onClose();
      toast({ title: 'Saved', tone: 'success' });
    } else if (outcome === 'conflict') {
      // The choice is above the text: bring it into view and to a screen reader's attention.
      conflictRef.current?.focus();
    } else if (outcome === 'gone') {
      // The page shows where the document went, and offers this text back.
      onClose();
    }
  };

  /** Throw away a new note that was never saved, rather than leave it empty in the library. */
  const discardNote = () => {
    kept.finish();
    onClose();
    if (window.history.length > 1) window.history.back();
    else navigate(paths.library(doc.folderId), { replace: true });
    // Delete once the page has moved on, so it never shows "not found" on the way out.
    window.setTimeout(() => {
      deleteDocsForever([doc.id]).then(
        () => toast({ title: 'Note discarded' }),
        () => {},
      );
    }, 350);
  };

  const close = async () => {
    const neverSaved =
      ui.newNote && !base.content.trim() && base.title === opened.title && !doc.notes?.trim() && !doc.tags.length && !doc.favorite && !doc.pinned;
    if (neverSaved && !content.trim() && title.trim() === opened.title) return discardNote();
    if (dirty) {
      const ok = await confirmDialog({
        title: neverSaved ? 'Discard this note?' : 'Discard your changes?',
        message: neverSaved ? 'What you’ve written won’t be kept.' : 'Your edits since the last save won’t be kept.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        danger: true,
      });
      if (!ok) return;
      if (neverSaved) return discardNote();
    }
    kept.finish();
    onClose();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys in a menu or sheet opened from the editor (a portal, like the Insert menu on phones)
    // are theirs, and so is Escape while a menu is open: it closes the menu, not the editor.
    if (!root.current?.contains(e.target as Node)) return;
    if (e.key === 'Escape' && document.querySelector('[role="menu"]')) return;
    // The editor is its own world: page and app shortcuts stay out.
    e.stopPropagation();
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (e.key === 'Tab' && root.current) {
      // Keep Tab inside the editor (the page behind it is covered).
      const focusables = [...root.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (first && last && e.shiftKey && (document.activeElement === first || document.activeElement === root.current)) {
        e.preventDefault();
        last.focus();
      } else if (first && last && !e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    } else if (mod && key === 's') {
      e.preventDefault();
      void save(false);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      void close();
    } else if (mod && e.target === area.current && (key === 'b' || key === 'i' || key === 'k')) {
      e.preventDefault();
      act(key === 'b' ? bold : key === 'i' ? italic : link);
    }
  };

  const restoreDraft = () => {
    if (!draft) return;
    edit({ title: draft.title, content: draft.content });
    setDraft(null);
  };

  const showWrite = isDesktop || view === 'write';
  const showPreview = isDesktop || view === 'preview';
  const words = countWords(content);

  return createPortal(
    <motion.div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="Edit Markdown"
      // Focusable, so clicking the preview keeps focus (and the shortcuts) in the editor.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      initial={prefersReducedMotion() ? { opacity: 0 } : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-[75] flex flex-col bg-bg outline-none"
    >
      <header className="shrink-0 border-b border-line bg-bg-elev pt-safe">
        <div className="flex h-14 items-center gap-2 px-2.5 sm:px-4">
          <IconButton icon={X} label="Close editor" onClick={() => void close()} className="rounded-full" />
          <p className="hidden min-w-0 flex-1 truncate text-[13px] text-fg-subtle sm:block" aria-live="polite">
            {saving ? 'Saving…' : conflict ? 'Not saved: choose which text to keep' : dirty ? 'Unsaved changes' : 'All changes saved'}
            <span> · {words.toLocaleString('en-GB')} words</span>
          </p>
          {!isDesktop && (
            <div className="flex min-w-0 flex-1 justify-center sm:flex-none">
              <Segmented<View>
                size="sm"
                ariaLabel="Editor view"
                value={view}
                onChange={setView}
                options={[
                  { value: 'write', label: 'Write', icon: PenLine },
                  { value: 'preview', label: 'Preview', icon: Eye },
                ]}
              />
            </div>
          )}
          <Button
            variant="primary"
            size="sm"
            loading={saving}
            onClick={() => void (dirty ? save(true) : close())}
            title={dirty ? 'Save and close (⌘S saves and keeps editing)' : 'Close the editor'}
          >
            {dirty ? 'Save' : 'Done'}
          </Button>
        </div>
      </header>

      {draft && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-accent-soft/50 px-4 py-2.5 text-[13.5px] sm:px-6">
          <FileClock size={16} className="text-accent-ink" aria-hidden />
          <p className="min-w-0 flex-1 text-fg">You have unsaved edits from {timeAgoInline(draft.at, { on: false })}.</p>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              kept.clear();
              setDraft(null);
            }}
          >
            Discard
          </Button>
          <Button size="xs" variant="soft" onClick={restoreDraft}>
            Restore them
          </Button>
        </div>
      )}

      {conflict && (
        <div
          ref={conflictRef}
          tabIndex={-1}
          role="alert"
          className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-warning/30 bg-warning-soft px-4 py-2.5 text-[13.5px] sm:px-6"
        >
          <TriangleAlert size={16} className="text-warning" aria-hidden />
          <p className="min-w-0 flex-1 basis-60 text-fg">
            This document changed somewhere else while you were editing. Choose which text to go on with: the other one is kept in Versions.
          </p>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              takeTheirs();
              area.current?.focus();
            }}
          >
            Use the newer text
          </Button>
          <Button
            size="xs"
            variant="soft"
            onClick={() => {
              keepMine();
              area.current?.focus();
            }}
          >
            Keep mine
          </Button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {showWrite && (
          <section aria-label="Write" className="flex min-w-0 flex-1 flex-col lg:border-r lg:border-line">
            <div className="shrink-0 px-4 pt-4 sm:px-6">
              <label htmlFor="doc-editor-title" className="sr-only">
                Title
              </label>
              <textarea
                id="doc-editor-title"
                ref={titleRef}
                rows={1}
                value={title}
                onChange={(e) => edit({ title: e.target.value.replace(/\s*\n\s*/g, ' ') })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    area.current?.focus();
                  }
                }}
                placeholder="Title"
                className="block w-full resize-none bg-transparent font-display text-[26px] leading-tight font-medium tracking-[-0.015em] text-fg outline-none [field-sizing:content] placeholder:text-fg-faint sm:text-[30px]"
              />
              <EditorToolbar onAction={act} className="-mx-1 mt-3 border-y border-line py-1.5" />
            </div>
            <label htmlFor="doc-editor-body" className="sr-only">
              Document text (Markdown)
            </label>
            <textarea
              id="doc-editor-body"
              ref={area}
              value={content}
              onChange={(e) => {
                typed.current = e.target.value;
                noteCaret();
                edit({ content: e.target.value });
              }}
              onSelect={noteCaret}
              spellCheck
              placeholder={'Start writing…\n\n## A heading\n\nText with **bold**, _italic_ and [links](https://example.com). Use Insert for charts, timelines and more.'}
              className="min-h-0 w-full flex-1 resize-none bg-transparent px-4 pt-4 pb-[calc(var(--safe-bottom)+32px)] font-mono text-base leading-[1.7] text-fg outline-none placeholder:text-fg-faint sm:px-6 md:text-[14px]"
            />
          </section>
        )}
        {showPreview && (
          <section aria-label="Preview" className="min-w-0 flex-1 overflow-y-auto overscroll-contain bg-bg px-5 pt-6 pb-[calc(var(--safe-bottom)+48px)] sm:px-8">
            <p className="mb-4 text-[11.5px] font-semibold tracking-[0.1em] text-fg-faint uppercase">Preview</p>
            <h1 className="urnd-measure mb-6 font-display text-[30px] leading-[1.1] font-medium tracking-[-0.02em] text-fg">{title.trim() || 'Untitled'}</h1>
            {content.trim() ? (
              <DocRenderer content={content} sources={doc.sources} idPrefix="edit-" />
            ) : (
              <p className="urnd-measure text-[15px] text-fg-subtle">Nothing to preview yet.</p>
            )}
          </section>
        )}
      </div>
    </motion.div>,
    document.body,
  );
}
