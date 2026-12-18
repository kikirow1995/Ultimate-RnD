import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { ArrowUp, Globe, Square } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isTouchLike } from '../lib/dom';

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
  webSearch: boolean;
  onWebSearch: (on: boolean) => void;
  autoFocus?: boolean;
}

/** Question box: Enter sends (Shift+Enter for a new line; on touch screens Return adds a line), web search toggle, stop. */
export function ChatComposer({ value, onChange, onSend, onStop, busy, webSearch, onWebSearch, autoFocus }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const canSend = !!value.trim() && !busy;

  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // Grow with the text where CSS field-sizing isn't supported.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || CSS.supports?.('field-sizing', 'content')) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || isTouchLike()) return;
    e.preventDefault();
    if (canSend) onSend();
  };

  return (
    <div className="shrink-0 border-t border-line bg-surface px-3 pt-3 pb-[max(12px,var(--safe-bottom))] sm:px-4 lg:pb-4">
      <div className="rounded-[20px] border border-line-strong bg-bg-elev shadow-card transition-colors focus-within:border-accent/60">
        <label htmlFor="doc-ask-input" className="sr-only">
          Your question
        </label>
        <textarea
          id="doc-ask-input"
          ref={ref}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Ask anything about this document…"
          className="block max-h-40 min-h-[48px] w-full resize-none bg-transparent px-4 pt-3 pb-1 text-base leading-snug text-fg outline-none [field-sizing:content] placeholder:text-fg-faint sm:text-[14.5px]"
        />
        <div className="flex items-center justify-between gap-2 px-2 pb-2">
          <button
            type="button"
            role="switch"
            aria-checked={webSearch}
            onClick={() => onWebSearch(!webSearch)}
            title={webSearch ? 'Web search is on: Claude can look up newer information' : 'Web search is off: answers use the document only'}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors',
              webSearch ? 'border-accent/40 bg-accent-soft text-accent-ink' : 'border-line text-fg-subtle hover:text-fg',
            )}
          >
            <Globe size={14} aria-hidden />
            Web search
          </button>
          {busy ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop answering"
              title="Stop"
              className="grid size-9 place-items-center rounded-full bg-fg text-bg transition-transform active:scale-95"
            >
              <Square size={13} fill="currentColor" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onSend();
                ref.current?.focus();
              }}
              disabled={!canSend}
              aria-label="Send question"
              title="Send (Enter)"
              className="grid size-9 place-items-center rounded-full bg-accent-gradient text-on-accent shadow-[0_6px_16px_-8px_var(--accent)] transition-[transform,opacity] active:scale-95 disabled:opacity-35 disabled:shadow-none"
            >
              <ArrowUp size={18} strokeWidth={2.4} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
