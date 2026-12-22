import { useState, type ReactNode } from 'react';
import { ChevronDown, ExternalLink, Search, TriangleAlert } from 'lucide-react';
import type { Job, Source } from '@/types';
import { AgentOrb, initials } from '@/components/Brand';
import { Badge, Sheet } from '@/components/ui';
import { useRuntime } from '@/stores/runtime';
import { useSettings } from '@/stores/settings';
import { HOSTED } from '@/lib/hosted';
import { cn, domainOf, formatUsd, safeHref } from '@/lib/utils';
import { useNow } from '@/lib/hooks';
import { DomainAvatar } from '../ui/DomainAvatar';
import { formatClock } from '../lib/estimate';
import { AGENT_STATUS, activityLine, agentName, agentViews, displayStatus, orbStatus, thinkingTail } from './agentView';
import { LazyDoc } from './LazyDoc';

function Block({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="mt-6 first:mt-0">
      <h3 className="mb-2.5 flex items-center gap-2 text-[12px] font-semibold tracking-[0.06em] text-fg-subtle uppercase">
        {title}
        {count != null && <span className="font-medium tabular">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

/** A source link row (opens the page in a new tab). */
export function SourceRow({ source, compact }: { source: Pick<Source, 'url' | 'title' | 'n' | 'cited'>; compact?: boolean }) {
  const href = safeHref(source.url);
  const body = (
    <>
      <DomainAvatar url={source.url} size={compact ? 22 : 26} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-fg">{source.title || domainOf(source.url)}</span>
        <span className="block truncate text-[12px] text-fg-subtle">{domainOf(source.url)}</span>
      </span>
      {source.cited && <Badge tone="success">Cited</Badge>}
      {href && <ExternalLink size={14} className="shrink-0 text-fg-faint opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />}
    </>
  );
  const cls = 'group flex items-center gap-3 rounded-[12px] px-2 py-1.5 transition-colors';
  return href ? (
    <a href={href} target="_blank" rel="noreferrer noopener" className={cn(cls, 'hover:bg-surface-2')} title={source.title}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Everything one agent did: its brief, searches, sources and findings. */
export function AgentSheet({ job, agentId, jobLive, onClose }: { job: Job; agentId: string | null; jobLive: boolean; onClose: () => void }) {
  const view = agentId ? agentViews(job).find((v) => v.state.id === agentId) : undefined;
  const live = useRuntime((s) => (agentId ? s.jobs[job.id]?.agents[agentId] : undefined));
  const showThinking = useSettings((s) => s.showThinking);
  const [briefOpen, setBriefOpen] = useState(false);

  const state = view?.state;
  const status = state ? displayStatus(state.status, jobLive) : 'waiting';
  const meta = AGENT_STATUS[status];
  const name = view ? agentName(view) : '';
  const sources = state ? job.sources.filter((s) => state.sourceUrls.includes(s.url) || s.agentIds?.includes(state.id)) : [];
  const findings = state?.findings || (status === 'running' ? live?.text : '') || '';
  const now = useNow(status === 'running' ? 1000 : 60_000);
  const took = state?.startedAt ? (state.finishedAt ?? (status === 'running' ? now : state.startedAt)) - state.startedAt : undefined;

  return (
    <Sheet
      open={!!view}
      onClose={onClose}
      size="lg"
      tall
      title={
        view && (
          <span className="flex items-center gap-3">
            <AgentOrb index={view.index} status={orbStatus(status)} size={36} label={initials(name)} />
            <span className="min-w-0">
              <span className="block truncate">{name}</span>
              {view.brief?.role && <span className="block truncate text-[13px] font-normal text-fg-subtle">{view.brief.role}</span>}
            </span>
          </span>
        )
      }
    >
      {view && state && (
        <div className="pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={meta.tone} dot={status === 'running'}>
              {meta.label}
            </Badge>
            {took !== undefined && took > 0 && <Badge>{formatClock(took)}</Badge>}
            {!HOSTED && state.usage && <Badge>{formatUsd(state.usage.costUsd)}</Badge>}
          </div>

          <p className={cn('mt-3 text-[14px] leading-snug', status === 'error' || status === 'declined' ? 'text-danger' : 'text-fg-muted')}>
            {(status === 'error' || status === 'declined') && <TriangleAlert size={14} className="mr-1.5 inline -translate-y-px" aria-hidden />}
            {activityLine(state, status, live)}
          </p>

          {view.brief && (
            <div className="mt-5 rounded-[16px] border border-line bg-surface-2/60 p-4">
              <p className="text-[12px] font-semibold tracking-[0.06em] text-fg-subtle uppercase">Focus</p>
              <p className="mt-1 text-[14.5px] leading-snug text-fg">{view.brief.focus}</p>
              {view.brief.instructions && (
                <>
                  <button
                    type="button"
                    onClick={() => setBriefOpen((o) => !o)}
                    aria-expanded={briefOpen}
                    className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-accent-ink"
                  >
                    {briefOpen ? 'Hide the full brief' : 'Show the full brief'}
                    <ChevronDown size={14} className={cn('transition-transform', briefOpen && 'rotate-180')} aria-hidden />
                  </button>
                  {briefOpen && <p className="mt-2 text-[13.5px] leading-relaxed whitespace-pre-line text-fg-muted">{view.brief.instructions}</p>}
                </>
              )}
            </div>
          )}

          {showThinking && status === 'running' && live?.thinking && (
            <Block title="Thinking">
              <p className="text-[13.5px] leading-relaxed text-fg-subtle italic">
                {thinkingTail(live.thinking, 600)}
                <span className="ml-0.5 inline-block h-3.5 w-[2px] translate-y-0.5 animate-blink bg-fg-subtle" aria-hidden />
              </p>
            </Block>
          )}

          <div className="mt-6">
            <Block title="Searches" count={state.searches.length}>
              {state.searches.length ? (
                <ol className="flex flex-col gap-1">
                  {state.searches.map((q, i) => (
                    <li key={`${q.at}-${i}`} className="flex items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-[13.5px] text-fg">
                      <Search size={14} className="shrink-0 text-fg-faint" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{q.query}</span>
                      {q.results != null && (
                        <span className="shrink-0 text-[12px] text-fg-subtle tabular">
                          {q.results} {q.results === 1 ? 'result' : 'results'}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-[13.5px] text-fg-subtle">{HOSTED ? 'Claude doesn’t say what it searches for here. The sources it used are listed below.' : 'No searches yet.'}</p>
              )}
            </Block>

            <Block title="Sources" count={sources.length}>
              {sources.length ? (
                <div className="-mx-2 flex flex-col">
                  {sources.map((s) => (
                    <SourceRow key={s.url} source={s} />
                  ))}
                </div>
              ) : (
                <p className="text-[13.5px] text-fg-subtle">{status === 'running' ? 'Sources appear here as the agent reads them.' : 'No sources recorded.'}</p>
              )}
            </Block>

            <Block title={state.findings ? 'Findings' : 'Report so far'}>
              {findings ? (
                <div className="rounded-[16px] border border-line bg-surface-2/40 p-4">
                  <LazyDoc content={findings} sources={job.sources} streaming={!state.findings && status === 'running'} compact idPrefix={`agent-${state.id}-`} />
                </div>
              ) : (
                <p className="text-[13.5px] text-fg-subtle">{status === 'running' ? 'The report streams in here once the agent starts writing.' : 'No findings were written.'}</p>
              )}
            </Block>
          </div>
        </div>
      )}
    </Sheet>
  );
}
