import { Component, Suspense, memo, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { ChevronDown, CircleAlert, Copy } from 'lucide-react';
import type { Source } from '@/types';
import { cn } from '@/lib/utils';
import { parseBlock, type BlockLang, type ChartSpec, type DatatableSpec } from '../spec';
import { BLOCK_COMPONENTS } from '../blocks/registry';
import { useDrawn } from '../blocks/parts/draw';
import { chartRoom, diagramRoom, tableRoom } from '../blocks/parts/estimate';
import type { CitationClick } from './context';
import { copyWithToast } from './dom';

/** Short noun per block, for "Building chart…" placeholders. */
export const BLOCK_NOUNS: Record<BlockLang, string> = {
  chart: 'chart',
  datatable: 'table',
  stats: 'key figures',
  timeline: 'timeline',
  mermaid: 'diagram',
  scorecard: 'scorecard',
  proscons: 'pros and cons',
  faq: 'FAQ',
  calculator: 'calculator',
  flashcards: 'flashcards',
  quiz: 'quiz',
};

const ERROR_TITLES: Record<BlockLang, string> = {
  chart: 'This chart couldn’t be displayed',
  datatable: 'This table couldn’t be displayed',
  stats: 'These key figures couldn’t be displayed',
  timeline: 'This timeline couldn’t be displayed',
  mermaid: 'This diagram couldn’t be displayed',
  scorecard: 'This scorecard couldn’t be displayed',
  proscons: 'This pros and cons list couldn’t be displayed',
  faq: 'This FAQ couldn’t be displayed',
  calculator: 'This calculator couldn’t be displayed',
  flashcards: 'These flashcards couldn’t be displayed',
  quiz: 'This quiz couldn’t be displayed',
};

/** Typical rendered height per block type, so placeholders do not make the page jump. */
const HEIGHTS: Record<BlockLang, number> = {
  chart: 360,
  datatable: 260,
  stats: 150,
  timeline: 300,
  mermaid: 280,
  scorecard: 280,
  proscons: 240,
  faq: 220,
  calculator: 320,
  flashcards: 280,
  quiz: 300,
};

export const blockHeight = (lang: BlockLang, compact?: boolean) => Math.round(HEIGHTS[lang] * (compact ? 0.72 : 1));

/** The slow ones: they are drawn as the reader comes near, and keep the room they will need until then. */
const HEAVY: Partial<Record<BlockLang, (spec: unknown, compact?: boolean) => number>> = {
  chart: (spec, compact) => chartRoom(spec as ChartSpec, compact),
  datatable: (spec, compact) => tableRoom(spec as DatatableSpec, compact),
  mermaid: (spec, compact) => diagramRoom(spec as string, compact),
};

interface RichBlockProps {
  lang: BlockLang;
  body: string;
  /** False while the closing fence has not streamed in yet. */
  terminated: boolean;
  sources?: Source[];
  onCitationClick?: CitationClick;
  streaming?: boolean;
  compact?: boolean;
}

/** A fenced rich block: placeholder while streaming, the block component, or a calm error card. */
export const RichBlock = memo(function RichBlock({ lang, body, terminated, sources, onCitationClick, streaming, compact }: RichBlockProps) {
  const parsed = useMemo(() => (terminated ? parseBlock(lang, body) : null), [lang, body, terminated]);
  if (!parsed) return <BlockPlaceholder lang={lang} compact={compact} />;
  if (!parsed.ok) return <BlockError lang={lang} error={parsed.error} raw={body} />;
  const Block = BLOCK_COMPONENTS[lang];
  const room = HEAVY[lang]?.(parsed.spec, compact);
  const block = (
    <BlockBoundary lang={lang} raw={body}>
      <Suspense fallback={<BlockSkeleton lang={lang} height={room ?? blockHeight(lang, compact)} />}>
        <Block spec={parsed.spec} raw={body} sources={sources} onCitationClick={onCitationClick} streaming={streaming} compact={compact} />
      </Suspense>
    </BlockBoundary>
  );
  return (
    <div className="urnd-block" data-lang={lang}>
      {room === undefined ? block : <WhenNear waiting={<BlockSkeleton lang={lang} height={room} still />}>{block}</WhenNear>}
    </div>
  );
});

/** Shows `waiting` until the reader comes near (or the page has a quiet moment), then its children for good. */
function WhenNear({ waiting, children }: { waiting: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  return useDrawn(ref) ? children : <div ref={ref}>{waiting}</div>;
}

/** Shimmering stand-in for a block that is still being written. */
export function BlockPlaceholder({ lang, compact }: { lang: BlockLang; compact?: boolean }) {
  return (
    <div className="urnd-block" data-lang={lang}>
      <div className="md-block-pending" style={{ minHeight: blockHeight(lang, compact) }} role="status">
        <span className="md-block-pending-dot" aria-hidden />
        <span>Building {BLOCK_NOUNS[lang]}…</span>
      </div>
    </div>
  );
}

/** Keeps a block's place. `still`: out of sight for now, so nothing moves. */
function BlockSkeleton({ lang, height, still }: { lang: BlockLang; height: number; still?: boolean }) {
  return (
    <div
      className="md-block-skeleton"
      data-still={still ? '' : undefined}
      style={{ height: Math.round(height) }}
      aria-busy="true"
      aria-label={`Loading ${BLOCK_NOUNS[lang]}`}
    />
  );
}

/** Shown when a block's data is invalid or its component fails; the rest of the document still renders. */
export function BlockError({ lang, error, raw, onRetry }: { lang: BlockLang; error: string; raw: string; onRetry?: () => void }) {
  const [open, setOpen] = useState(false);
  const pretty = useMemo(() => prettySource(raw), [raw]);
  return (
    <div className="urnd-block" data-lang={lang}>
      <div className="md-block-error" role="group" aria-label={ERROR_TITLES[lang]}>
        <div className="md-block-error-head">
          <span className="md-block-error-icon" aria-hidden>
            <CircleAlert size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="md-block-error-title">{ERROR_TITLES[lang]}</p>
            <p className="md-block-error-text">Its data has a problem. The rest of the document is fine.</p>
          </div>
        </div>
        <div className="md-block-error-actions">
          <button type="button" className="md-chip-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <ChevronDown size={14} aria-hidden className={cn('transition-transform', open && 'rotate-180')} />
            {open ? 'Hide details' : 'Show details'}
          </button>
          {onRetry && (
            <button type="button" className="md-chip-btn" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
        {open && (
          <div className="md-block-error-details">
            <p className="md-block-error-msg">{error}</p>
            <div className="md-block-error-src">
              <button type="button" className="md-code-copy" onClick={() => void copyWithToast(raw, 'Source copied')}>
                <Copy size={13} aria-hidden />
                <span>Copy</span>
              </button>
              <pre tabIndex={0} aria-label="Block source">
                <code>{pretty}</code>
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Pretty-print JSON sources; leave anything else as written. */
function prettySource(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw.trim();
  }
}

class BlockBoundary extends Component<{ lang: BlockLang; raw: string; children: ReactNode }, { error: Error | null; raw: string }> {
  state = { error: null as Error | null, raw: this.props.raw };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  static getDerivedStateFromProps(props: { raw: string }, state: { error: Error | null; raw: string }) {
    // New block data: give the component another chance.
    return props.raw !== state.raw ? { error: null, raw: props.raw } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[doc] ${this.props.lang} block failed`, error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <BlockError lang={this.props.lang} error={error.message || String(error)} raw={this.props.raw} onRetry={() => this.setState({ error: null })} />;
  }
}
