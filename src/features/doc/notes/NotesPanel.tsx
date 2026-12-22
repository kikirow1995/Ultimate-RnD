import { useEffect, useRef, useState } from 'react';
import { Check, Eye, Lock, PenLine } from 'lucide-react';
import { Segmented, Spinner } from '@/components/ui';
import { DocRenderer } from '@/doc/DocRenderer';
import { STORAGE_COPY, storageProblem } from '@/db/errors';
import { updateDoc } from '@/db/repo';
import { toast } from '@/stores/ui';
import type { Doc } from '@/types';

type Mode = 'write' | 'preview';
type SaveState = 'idle' | 'saving' | 'saved';

const SAVE_AFTER_MS = 600;

/**
 * Private notes on the document (Markdown, saved as you type). Answers from Ask can be
 * saved here too.
 */
export function NotesPanel({ doc, onCitation, autoFocus }: { doc: Doc; onCitation: (n: number) => void; autoFocus?: boolean }) {
  const [text, setText] = useState(doc.notes ?? '');
  const [mode, setMode] = useState<Mode>(() => (doc.notes?.trim() ? 'preview' : 'write'));
  const [state, setState] = useState<SaveState>('idle');
  const dirty = useRef(false);
  const latest = useRef(text);

  // Saving: debounced while typing, flushed when the panel closes or the page hides.
  const [saver] = useState(() => {
    let timer = 0;
    const save = async () => {
      window.clearTimeout(timer);
      timer = 0;
      if (!dirty.current) return;
      dirty.current = false;
      setState('saving');
      try {
        await updateDoc(doc.id, { notes: latest.current }, { touch: false });
        setState('saved');
      } catch (err) {
        dirty.current = true;
        setState('idle');
        const problem = storageProblem(err);
        toast({
          title: 'Couldn’t save your notes',
          description: `Your text is still here. ${problem ? STORAGE_COPY[problem].message : 'Try again in a moment.'}`,
          tone: 'danger',
        });
      }
    };
    return {
      schedule: () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void save(), SAVE_AFTER_MS);
      },
      flush: () => void save(),
    };
  });

  useEffect(() => {
    const flush = () => saver.flush();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [saver]);

  // Notes changed elsewhere (e.g. "Save to notes" from Ask): take them in unless you're mid-edit.
  const incoming = doc.notes ?? '';
  useEffect(() => {
    if (!dirty.current && incoming !== latest.current) {
      latest.current = incoming;
      setText(incoming);
    }
  }, [incoming]);

  // Fade "Saved" after a moment.
  useEffect(() => {
    if (state !== 'saved') return;
    const t = window.setTimeout(() => setState((s) => (s === 'saved' ? 'idle' : s)), 2200);
    return () => window.clearTimeout(t);
  }, [state]);

  const onChange = (value: string) => {
    setText(value);
    latest.current = value;
    dirty.current = true;
    saver.schedule();
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-1 pb-3 sm:px-5">
        <Segmented<Mode>
          size="sm"
          ariaLabel="Notes view"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'write', label: 'Write', icon: PenLine },
            { value: 'preview', label: 'Preview', icon: Eye },
          ]}
        />
        <span className="flex items-center gap-1.5 text-[12px] text-fg-subtle" aria-live="polite">
          {state === 'saving' ? (
            <>
              <Spinner size={12} /> Saving
            </>
          ) : state === 'saved' ? (
            <>
              <Check size={13} className="text-success" aria-hidden /> Saved
            </>
          ) : (
            <>
              <Lock size={12} aria-hidden /> Only you can see these
            </>
          )}
        </span>
      </div>
      <div data-no-drag className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-5">
        {mode === 'write' ? (
          <>
            <label htmlFor="doc-notes-input" className="sr-only">
              Your notes
            </label>
            <textarea
              id="doc-notes-input"
              value={text}
              onChange={(e) => onChange(e.target.value)}
              onBlur={() => saver.flush()}
              autoFocus={autoFocus}
              placeholder={'Jot down thoughts, questions and next steps.\n\nMarkdown works: **bold**, - lists, ## headings.'}
              className="block h-full min-h-[280px] w-full resize-none rounded-[16px] border border-line bg-bg-elev px-4 py-3.5 font-sans text-base leading-[1.6] text-fg outline-none placeholder:text-fg-faint focus:border-[var(--focus-ring)] sm:text-[14.5px]"
            />
          </>
        ) : text.trim() ? (
          <div className="rounded-[16px] border border-line bg-bg-elev px-4 py-3.5">
            <DocRenderer content={text} sources={doc.sources} onCitationClick={onCitation} compact idPrefix="notes-" />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setMode('write')}
            className="flex w-full flex-col items-center gap-2 rounded-[16px] border border-dashed border-line-strong px-6 py-12 text-center text-[14px] text-fg-muted hover:bg-surface-2"
          >
            <PenLine size={20} className="text-accent-ink" aria-hidden />
            No notes yet. Start writing.
          </button>
        )}
      </div>
    </div>
  );
}
