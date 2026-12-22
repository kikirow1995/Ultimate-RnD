import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ChevronDown, Globe, ListTree, PenLine, ScrollText, SquarePen } from 'lucide-react';
import type { Job, JobLogEntry, Source } from '@/types';
import { AgentOrb } from '@/components/Brand';
import { Button, Skeleton } from '@/components/ui';
import { useRuntime } from '@/stores/runtime';
import { DEPTH_PRESETS } from '@/stores/settings';
import { getTemplate } from '@/lib/templates';
import { useModelInfo } from '@/lib/modelsLive';
import { cn } from '@/lib/utils';
import { IconTile } from '../composer/parts';
import { useThrottled } from '../ui/hooks';
import { approxWords } from '../lib/progress';
import { formatClock } from '../lib/estimate';
import { teamSummary } from '../lib/summary';
import { thinkingTail } from './agentView';
import { SourceRow } from './AgentSheet';
import { LazyDoc } from './LazyDoc';

const eyebrow = 'text-[12px] font-semibold tracking-[0.06em] text-fg-subtle uppercase';

function Caret() {
  return <span className="ml-0.5 inline-block h-3.5 w-[2px] translate-y-0.5 animate-blink bg-fg-subtle" aria-hidden />;
}

/* ───────────── Plan ───────────── */

/** The lead planner's plan: objective, outline and the data it wants (or "planning…"). */
export function PlanCard({ job, live, showThinking }: { job: Job; live: boolean; showThinking: boolean }) {
  const leadThinking = useRuntime((s) => s.jobs[job.id]?.leadThinking ?? '');
  const [open, setOpen] = useState(false);
  const plan = job.plan;

  if (!plan) {
    if (!live) return null;
    return (
      <section className="card animate-fade-up p-5" aria-labelledby="plan-heading">
        <div className="flex items-center gap-3.5">
          <AgentOrb index={0} status="lead" size={40} label="✦" />
          <div className="min-w-0">
            <h2 id="plan-heading" className="text-[16px] font-semibold text-fg">
              Planning the research
            </h2>
            <p className="text-[13.5px] text-fg-subtle">The lead planner is splitting your topic into angles for the team.</p>
          </div>
        </div>
        {showThinking && leadThinking && (
          <p className="mt-4 text-[13px] leading-relaxed text-fg-subtle italic">
            {thinkingTail(leadThinking, 280)}
            <Caret />
          </p>
        )}
        <div className="mt-5 flex flex-col gap-2.5" aria-hidden>
          <Skeleton className="h-3.5 w-3/4" />
          <Skeleton className="h-3.5 w-11/12" />
          <Skeleton className="h-3.5 w-2/3" />
        </div>
      </section>
    );
  }

  const shown = open ? plan.outline : plan.outline.slice(0, 3);
  return (
    <section className="card p-5" aria-labelledby="plan-heading">
      <div className="flex items-center gap-3">
        <IconTile icon={ListTree} />
        <h2 id="plan-heading" className="text-[16px] font-semibold text-fg">
          The plan
        </h2>
      </div>
      <p className="mt-3.5 text-[15px] leading-relaxed text-fg">{plan.objective}</p>
      {plan.outline.length > 0 && (
        <>
          <h3 className={cn(eyebrow, 'mt-5')}>Outline</h3>
          <ol className="mt-2.5 flex flex-col gap-3">
            {shown.map((o, i) => (
              <li key={`${i}-${o.heading}`} className="flex gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[12px] font-semibold text-fg-muted ring-1 ring-line tabular">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium text-fg">{o.heading}</span>
                  {o.purpose && <span className="block text-[13px] leading-snug text-fg-subtle">{o.purpose}</span>}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
      {open && plan.dataWishlist.length > 0 && (
        <>
          <h3 className={cn(eyebrow, 'mt-5')}>Data the team is hunting for</h3>
          <ul className="mt-2.5 flex flex-wrap gap-1.5">
            {plan.dataWishlist.map((d) => (
              <li key={d} className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[12.5px] text-fg-muted">
                {d}
              </li>
            ))}
          </ul>
        </>
      )}
      {(plan.outline.length > 3 || plan.dataWishlist.length > 0) && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="mt-4 inline-flex items-center gap-1 text-[13px] font-semibold text-accent-ink"
        >
          {open ? 'Show less' : plan.outline.length > 3 ? `Show all ${plan.outline.length} sections` : 'Show more'}
          <ChevronDown size={14} className={cn('transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      )}
    </section>
  );
}

/* ───────────── Live draft ───────────── */

function draftHeading(job: Job, active: boolean): string {
  if (active) return job.kind === 'deepen' ? 'Writing the new sections' : 'Writing the document';
  if (job.status === 'reviewing') return job.request.factCheck ? 'Fact-checking the draft' : 'Checking the draft';
  return 'Draft';
}

/**
 * The document as the writer streams it, following along unless the reader scrolls up.
 * `active` while the writer is streaming.
 */
export function DraftPreview({ job, active, showThinking }: { job: Job; active: boolean; showThinking: boolean }) {
  const liveDraft = useRuntime((s) => s.jobs[job.id]?.draft ?? '');
  const leadThinking = useRuntime((s) => (active ? (s.jobs[job.id]?.leadThinking ?? '') : ''));
  const raw = liveDraft || job.draft || '';
  const draft = useThrottled(raw, 280);
  const [follow, setFollow] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (follow && el) el.scrollTop = el.scrollHeight;
  }, [draft, follow]);

  const onScroll = () => {
    const el = box.current;
    if (el && follow && el.scrollHeight - el.scrollTop - el.clientHeight > 48) setFollow(false);
  };

  return (
    <section className="card overflow-hidden" aria-labelledby="draft-heading">
      <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
        <IconTile icon={PenLine} tone={active ? 'accent' : 'neutral'} />
        <div className="min-w-0 flex-1">
          <h2 id="draft-heading" className="text-[15px] font-semibold text-fg">
            {draftHeading(job, active)}
          </h2>
          <p className="text-[12.5px] text-fg-subtle tabular">{raw ? `About ${approxWords(raw.length).toLocaleString('en-GB')} words` : 'Starting…'}</p>
        </div>
        {active && (
          <Button variant={follow ? 'soft' : 'ghost'} size="sm" icon={ArrowDownToLine} aria-pressed={follow} onClick={() => setFollow((f) => !f)}>
            Follow
          </Button>
        )}
      </div>
      <div ref={box} onScroll={onScroll} className="max-h-[min(600px,62dvh)] overflow-y-auto overscroll-contain px-5 py-4">
        {showThinking && active && leadThinking && (
          <p className="mb-4 border-l-2 border-line-strong pl-3 text-[13px] leading-relaxed text-fg-subtle italic">{thinkingTail(leadThinking, 220)}</p>
        )}
        {draft ? (
          <LazyDoc content={draft} sources={job.sources} streaming={active} compact idPrefix="draft-" />
        ) : (
          <div className="flex flex-col gap-2.5 py-1" aria-hidden>
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-11/12" />
          </div>
        )}
      </div>
    </section>
  );
}

/* ───────────── Sources ───────────── */

const SOURCE_LIMIT = 8;

/** Every source the team found, newest first. New ones fade in. */
export function SourcesPanel({ sources, live }: { sources: Source[]; live: boolean }) {
  const initial = useRef<Set<string> | null>(null);
  if (initial.current === null) initial.current = new Set(sources.map((s) => s.url));
  const [all, setAll] = useState(false);
  const sorted = [...sources].sort((a, b) => b.n - a.n);
  const shown = all ? sorted : sorted.slice(0, SOURCE_LIMIT);
  const cited = sources.filter((s) => s.cited).length;

  return (
    <section className="card p-4" aria-labelledby="sources-heading">
      <div className="flex items-center gap-3 px-1">
        <IconTile icon={Globe} />
        <div className="min-w-0 flex-1">
          <h2 id="sources-heading" className="text-[15px] font-semibold text-fg">
            Sources <span className="font-medium text-fg-subtle tabular">{sources.length}</span>
          </h2>
          {cited > 0 && <p className="text-[12.5px] text-fg-subtle">{cited} cited in the document</p>}
        </div>
      </div>
      {sources.length ? (
        <ul className="mt-3 flex flex-col" aria-live={live ? 'polite' : undefined} aria-relevant="additions">
          {shown.map((s) => (
            <li key={s.url} className={cn(!initial.current?.has(s.url) && 'animate-fade-up')}>
              <SourceRow source={s} compact />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 px-1 pb-1 text-[13.5px] leading-snug text-fg-subtle">
          {live ? 'Sources appear here as the agents find them.' : 'No sources were collected.'}
        </p>
      )}
      {sorted.length > SOURCE_LIMIT && (
        <button type="button" onClick={() => setAll((a) => !a)} className="mt-2 w-full rounded-[12px] py-2 text-[13px] font-semibold text-accent-ink hover:bg-surface-2">
          {all ? 'Show fewer' : `Show all ${sorted.length}`}
        </button>
      )}
    </section>
  );
}

/* ───────────── Event log ───────────── */

const LEVEL_DOT: Record<JobLogEntry['level'], string> = { info: 'bg-fg-faint', success: 'bg-success', warn: 'bg-warning', error: 'bg-danger' };

/** The runner's log, collapsed to its latest line. */
export function EventLog({ log, start }: { log: JobLogEntry[]; start: number }) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const last = log.at(-1);

  useEffect(() => {
    if (open && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [open, log.length]);

  return (
    <section className="card overflow-hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="event-log" className="flex w-full items-center gap-3 p-4 text-left hover:bg-surface-2/50">
        <IconTile icon={ScrollText} />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-fg">Event log</span>
          <span className="block truncate text-[12.5px] text-fg-subtle">{last ? last.message : 'Nothing logged yet'}</span>
        </span>
        <span className="text-[12px] text-fg-faint tabular">{log.length}</span>
        <ChevronDown size={16} className={cn('shrink-0 text-fg-subtle transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <ol id="event-log" ref={list} className="max-h-[340px] overflow-y-auto border-t border-line px-4 py-3">
          {log.map((e, i) => (
            <li key={`${e.at}-${i}`} className="flex items-start gap-3 py-1 text-[12.5px] leading-snug">
              <span className="w-12 shrink-0 pt-px font-mono text-[11.5px] text-fg-faint tabular">{formatClock(e.at - start)}</span>
              <span className={cn('mt-[6px] size-1.5 shrink-0 rounded-full', LEVEL_DOT[e.level])} aria-hidden />
              <span className={cn('min-w-0', e.level === 'error' ? 'text-danger' : e.level === 'warn' ? 'text-warning' : 'text-fg-muted')}>{e.message}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* ───────────── The request ───────────── */

/** What the user asked for, with a shortcut to tweak it and run again. */
export function BriefCard({ job, onEdit }: { job: Job; onEdit: () => void }) {
  const r = job.request;
  const template = getTemplate(r.templateId);
  const researchModel = useModelInfo(r.models.research);
  const rows: [string, string][] = [
    ['Template', `${template.emoji} ${template.name}`],
    ['Depth', DEPTH_PRESETS[r.depth].label],
    ['Team', teamSummary({ agents: r.agents, effort: r.effort }, researchModel)],
    ['Web', r.webSearch ? `Up to ${r.searchesPerAgent} searches per agent${r.webFetch ? ', reads full pages' : ''}` : 'Off'],
    ['Fact-check', r.factCheck ? 'On' : 'Off'],
  ];
  return (
    <section className="card p-5" aria-labelledby="brief-heading">
      <h2 id="brief-heading" className={eyebrow}>
        What you asked
      </h2>
      <p className="mt-2 font-display text-[19px] leading-snug text-fg">“{r.topic}”</p>
      {r.instructions && <p className="mt-2 text-[13.5px] leading-snug text-fg-muted">{r.instructions}</p>}
      <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-fg-subtle">{k}</dt>
            <dd className="text-fg">{v}</dd>
          </div>
        ))}
      </dl>
      <Button variant="secondary" size="sm" icon={SquarePen} onClick={onEdit} className="mt-4">
        Edit and run again
      </Button>
    </section>
  );
}
