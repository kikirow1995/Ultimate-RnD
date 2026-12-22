import { memo, type ReactNode } from 'react';
import { CircleAlert, CircleStop, Copy, FileCheck2, FilePlus2, Globe, KeyRound, NotebookPen, RotateCcw, Sparkles } from 'lucide-react';
import { STOPPED } from '@/ai/chat';
import { Link } from 'wouter';
import { Button } from '@/components/ui';
import { DocRenderer } from '@/doc/DocRenderer';
import { paths } from '@/app/paths';
import { cn, domainOf, safeHref } from '@/lib/utils';
import { useSettings } from '@/stores/settings';
import type { ChatMessage, Source } from '@/types';
import { sourcesKey } from '../body/DocBody';
import { copyWithToast } from '../lib/dom';
import type { ChatProblem, PendingAnswer } from './chatStore';

export function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[86%] rounded-[20px] rounded-br-[6px] bg-accent-soft px-3.5 py-2.5 text-[14.5px] leading-[1.5] whitespace-pre-wrap text-fg">{text}</p>
    </div>
  );
}

function AssistantHeader({ children }: { children?: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-center gap-2 text-[12.5px] font-medium text-fg-subtle">
      <span className="grid size-[22px] place-items-center rounded-full bg-accent-gradient text-on-accent" aria-hidden>
        <Sparkles size={12} strokeWidth={2.4} />
      </span>
      <span>Claude</span>
      {children}
    </div>
  );
}

function WebSources({ list }: { list: { url: string; title: string }[] }) {
  const links = list.filter((s) => safeHref(s.url)).slice(0, 6);
  if (!links.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      {links.map((s, i) => (
        <a
          key={i}
          href={safeHref(s.url)!}
          target="_blank"
          rel="noopener noreferrer"
          title={s.title}
          className="inline-flex max-w-[220px] items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[12px] text-fg-muted hover:text-fg"
        >
          <Globe size={12} className="shrink-0" aria-hidden />
          <span className="truncate">{domainOf(s.url)}</span>
        </a>
      ))}
    </div>
  );
}

interface AnswerProps {
  message: ChatMessage;
  index: number;
  sources: Source[];
  onCitation: (n: number) => void;
  onSaveToNotes: (message: ChatMessage) => void;
  onAddToDoc: (message: ChatMessage) => void;
  /** Its heading, when the answer is in the document already. */
  headingId: string | null | undefined;
  onShowInDoc: (headingId: string) => void;
  /** Offered on a failed answer that is the last message. */
  onRetry?: () => void;
}

/** A saved answer: rendered Markdown with citations, web sources, and what can be done with it. */
export const AssistantBubble = memo(
  function AssistantBubble({ message, index, sources, onCitation, onSaveToNotes, onAddToDoc, headingId, onShowInDoc, onRetry }: AnswerProps) {
    const text = message.text.trim();
    // Stopping is the reader's choice: say so calmly rather than as a failure.
    const stopped = message.error === STOPPED;
    return (
      <div>
        <AssistantHeader />
        {text && <DocRenderer content={text} sources={sources} onCitationClick={onCitation} compact idPrefix={`c${index}-`} />}
        {stopped && (
          <div className="mt-1 flex items-center gap-2 rounded-[14px] border border-line bg-surface-2 px-3 py-2 text-[13.5px] text-fg-muted">
            <CircleStop size={16} className="shrink-0 text-fg-subtle" aria-hidden />
            <p className="min-w-0 flex-1">{text ? 'You stopped this answer early.' : 'You stopped this answer.'}</p>
            {onRetry && (
              <Button size="xs" variant="secondary" icon={RotateCcw} onClick={onRetry}>
                Ask again
              </Button>
            )}
          </div>
        )}
        {message.error && !stopped && (
          <div
            className={cn(
              'mt-1 flex items-start gap-2 rounded-[14px] border px-3 py-2.5 text-[13.5px] text-fg',
              text ? 'border-warning/25 bg-warning-soft' : 'border-danger/25 bg-danger-soft',
            )}
          >
            <CircleAlert size={16} className={cn('mt-0.5 shrink-0', text ? 'text-warning' : 'text-danger')} aria-hidden />
            <div className="min-w-0 flex-1">
              <p>{text ? 'The answer stopped early.' : 'Couldn’t answer this one.'}</p>
              <p className="text-fg-muted">{message.error}</p>
            </div>
            {onRetry && (
              <Button size="xs" variant="secondary" icon={RotateCcw} onClick={onRetry}>
                Retry
              </Button>
            )}
          </div>
        )}
        {message.sources && <WebSources list={message.sources} />}
        {text && (
          <div className="-mx-2 mt-1.5 flex flex-wrap gap-x-0.5 gap-y-1">
            <Button size="xs" variant="ghost" icon={Copy} onClick={() => void copyWithToast(text, 'Answer copied')}>
              Copy
            </Button>
            <Button size="xs" variant="ghost" icon={NotebookPen} onClick={() => onSaveToNotes(message)}>
              Save to notes
            </Button>
            {headingId ? (
              <Button size="xs" variant="ghost" icon={FileCheck2} onClick={() => onShowInDoc(headingId)}>
                Show in document
              </Button>
            ) : (
              // Half an answer doesn't belong in the document.
              !message.error && (
                <Button size="xs" variant="ghost" icon={FilePlus2} onClick={() => onAddToDoc(message)}>
                  Add to document
                </Button>
              )
            )}
          </div>
        )}
      </div>
    );
  },
  (a, b) =>
    a.message.id === b.message.id &&
    a.message.text === b.message.text &&
    a.message.error === b.message.error &&
    a.index === b.index &&
    a.headingId === b.headingId &&
    !!a.onRetry === !!b.onRetry &&
    sourcesKey(a.sources) === sourcesKey(b.sources),
);

/** The answer while it streams: what Claude is doing, then the text with a caret. */
export function LiveAnswer({ pending, sources, onCitation, onStop }: { pending: PendingAnswer; sources: Source[]; onCitation: (n: number) => void; onStop: () => void }) {
  const showThinking = useSettings((s) => s.showThinking);
  const lastSearch = pending.searches.at(-1);
  const waiting = !pending.text.trim();
  const thought = showThinking ? pending.thinking.trim().split('\n').filter(Boolean).at(-1) : undefined;

  return (
    <div aria-busy={!pending.savedId}>
      <AssistantHeader>
        {!pending.savedId && (
          <button type="button" onClick={onStop} className="ml-auto rounded-full px-2 py-0.5 text-[12px] font-medium text-fg-subtle hover:bg-surface-2 hover:text-fg">
            Stop
          </button>
        )}
      </AssistantHeader>
      {waiting ? (
        <div className="flex flex-col gap-1.5 py-1 text-[13.5px] text-fg-muted">
          <span className="flex items-center gap-2.5">
            <span className="doc-dots text-accent-ink" aria-hidden>
              <span />
              <span />
              <span />
            </span>
            {lastSearch ? `Searching the web for “${lastSearch}”` : pending.thinking ? 'Thinking it through' : 'Reading the document'}
          </span>
          {thought && <p className="line-clamp-2 pl-[30px] text-[12.5px] text-fg-faint italic">{thought}</p>}
        </div>
      ) : (
        <div className={pending.savedId ? undefined : 'doc-caret'}>
          <DocRenderer content={pending.text} sources={sources} onCitationClick={onCitation} compact streaming={!pending.savedId} idPrefix="c-live-" />
        </div>
      )}
    </div>
  );
}

/** A failed question, with Retry or a way to connect an account. */
export function ProblemCard({ problem, onRetry, onDismiss }: { problem: ChatProblem; onRetry: () => void; onDismiss: () => void }) {
  const noKey = problem.kind === 'no_key';
  return (
    <div role="alert" className="rounded-[18px] border border-line bg-surface-2 p-4">
      <div className="flex items-start gap-3">
        <span className={noKey ? 'grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink' : 'grid size-9 shrink-0 place-items-center rounded-full bg-danger-soft text-danger'}>
          {noKey ? <KeyRound size={17} aria-hidden /> : <CircleAlert size={17} aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold text-fg">{problem.title}</p>
          <p className="mt-0.5 text-[13.5px] leading-snug text-fg-muted">{problem.message}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
        {noKey ? (
          <Link
            href={paths.settings('account')}
            className="inline-flex h-9 items-center gap-1.5 rounded-[11px] bg-accent-gradient px-3.5 text-[13px] font-semibold text-on-accent"
          >
            <KeyRound size={15} aria-hidden />
            Open Settings
          </Link>
        ) : (
          problem.retryable && (
            <Button size="sm" variant="primary" icon={RotateCcw} onClick={onRetry}>
              Try again
            </Button>
          )
        )}
      </div>
    </div>
  );
}
