import { memo } from 'react';
import { BookOpen, Globe, Search } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type { AgentBrief, AgentState, Job } from '@/types';
import { AgentOrb, initials } from '@/components/Brand';
import { Badge, Skeleton } from '@/components/ui';
import { useRuntime } from '@/stores/runtime';
import { cn } from '@/lib/utils';
import { DomainAvatar } from '../ui/DomainAvatar';
import { agentProgress } from '../lib/progress';
import { AGENT_STATUS, activityLine, agentName, agentViews, displayStatus, orbStatus, thinkingTail } from './agentView';

function Counts({ state }: { state: AgentState }) {
  const items = [
    { icon: Search, n: state.searches.length, one: 'search', many: 'searches' },
    { icon: Globe, n: state.sourceUrls.length, one: 'source', many: 'sources' },
    { icon: BookOpen, n: state.fetches ?? 0, one: 'page read', many: 'pages read' },
  ].filter((i, k) => k < 2 || i.n > 0);
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-fg-subtle tabular">
      {items.map(({ icon: Icon, n, one, many }) => (
        <span key={one} className="inline-flex items-center gap-1">
          <Icon size={12} aria-hidden />
          {n} {n === 1 ? one : many}
        </span>
      ))}
    </p>
  );
}

const AgentCard = memo(function AgentCard({
  jobId,
  state,
  brief,
  index,
  jobLive,
  offline,
  showThinking,
  searchesPerAgent,
  webSearch,
  onOpen,
}: {
  jobId: string;
  state: AgentState;
  brief: AgentBrief | undefined;
  index: number;
  jobLive: boolean;
  offline: boolean;
  showThinking: boolean;
  searchesPerAgent: number;
  webSearch: boolean;
  onOpen: (agentId: string) => void;
}) {
  const status = displayStatus(state.status, jobLive);
  const meta = AGENT_STATUS[status];
  const name = agentName({ state, brief, index });
  const running = status === 'running';
  // Only what the card shows: its report streams in too, but that is for the agent's own sheet.
  const live = useRuntime(
    useShallow((s) => {
      const a = running ? s.jobs[jobId]?.agents[state.id] : undefined;
      return { activity: a?.activity, lastResults: a?.lastResults, thinking: showThinking && a?.thinking ? thinkingTail(a.thinking) : '' };
    }),
  );
  const { thinking } = live;
  const activity = activityLine(state, status, live, offline);
  const queries = state.searches.slice(-2).reverse();
  const results = (live.lastResults ?? []).slice(0, 2);
  const progress = agentProgress(state, searchesPerAgent, webSearch);

  return (
    <article
      className={cn(
        'group relative flex min-w-0 flex-col overflow-hidden rounded-[22px] border bg-surface p-4 shadow-card transition-[border-color,box-shadow] duration-200 hover:border-line-strong',
        running ? 'border-accent/30' : 'border-line',
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(state.id)}
        className="absolute inset-0 z-10 rounded-[inherit] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        aria-label={`${name}: ${meta.label}. Open details`}
      />
      <div className="flex items-start gap-3">
        <AgentOrb index={index} status={orbStatus(status)} size={42} label={initials(name)} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-[15px] font-semibold text-fg">{name}</h3>
            <Badge tone={meta.tone} dot={running} className="shrink-0">
              {meta.label}
            </Badge>
          </div>
          {brief?.role && <p className="truncate text-[13px] text-fg-subtle">{brief.role}</p>}
        </div>
      </div>

      {brief?.focus && <p className="mt-3 line-clamp-2 text-[13.5px] leading-snug text-fg-muted">{brief.focus}</p>}

      <p
        className={cn(
          'mt-3 flex min-w-0 items-center gap-2 rounded-[12px] px-2.5 py-2 text-[12.5px] font-medium',
          running ? 'bg-accent-soft/60 text-fg' : status === 'error' || status === 'declined' ? 'bg-danger-soft/60 text-danger' : 'bg-surface-2 text-fg-muted',
        )}
      >
        {running && <span className="size-1.5 shrink-0 animate-breathe rounded-full bg-accent" aria-hidden />}
        <span key={activity} className="min-w-0 animate-fade-in truncate">
          {activity}
        </span>
      </p>

      {thinking && (
        <p className="mt-2.5 line-clamp-3 text-[12.5px] leading-relaxed text-fg-subtle italic">
          {thinking}
          <span className="ml-0.5 inline-block h-3 w-[2px] translate-y-0.5 animate-blink bg-fg-subtle not-italic" aria-hidden />
        </p>
      )}

      {(queries.length > 0 || results.length > 0) && (
        <ul className="mt-3 flex flex-col gap-1.5" aria-label="Latest searches">
          {queries.map((q) => (
            <li key={`${q.at}-${q.query}`} className="flex min-w-0 items-center gap-2 text-[12.5px] text-fg-muted">
              <Search size={12} className="shrink-0 text-fg-faint" aria-hidden />
              <span className="truncate">{q.query}</span>
              {q.results != null && <span className="ml-auto shrink-0 text-fg-faint tabular">{q.results}</span>}
            </li>
          ))}
          {results.map((r) => (
            <li key={r.url} className="flex min-w-0 animate-fade-up items-center gap-2 text-[12.5px] text-fg-muted">
              <DomainAvatar url={r.url} size={14} radius={4} />
              <span className="truncate">{r.title}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto pt-3.5">
        <Counts state={state} />
      </div>
      <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-line/40">
        <span
          className={cn('block h-full transition-[width] duration-700 forced-colors:bg-[Highlight]', status === 'done' ? 'bg-success/70' : status === 'error' || status === 'declined' ? 'bg-danger/60' : 'bg-accent-gradient')}
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </span>
    </article>
  );
});

function PlaceholderCard({ index }: { index: number }) {
  return (
    <div className="flex flex-col gap-3 rounded-[22px] border border-dashed border-line-strong p-4" aria-hidden>
      <div className="flex items-center gap-3">
        <AgentOrb index={index} status="waiting" size={42} />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-3.5 w-2/5" />
          <Skeleton className="h-3 w-3/5" />
        </div>
      </div>
      <Skeleton className="h-8 w-full rounded-[12px]" />
    </div>
  );
}

/** The research team: one live card per agent (ghost cards while the plan is drafted). */
export function AgentsSection({
  job,
  jobLive,
  offline,
  showThinking,
  onOpen,
}: {
  job: Job;
  jobLive: boolean;
  /** The device is offline: running agents wait for the connection to come back. */
  offline: boolean;
  showThinking: boolean;
  onOpen: (agentId: string) => void;
}) {
  const views = agentViews(job);
  const working = views.filter((v) => displayStatus(v.state.status, jobLive) === 'running').length;
  const done = views.filter((v) => v.state.status === 'done').length;
  const placeholders = !views.length && jobLive ? Math.min(job.request.agents, 6) : 0;
  if (!views.length && !placeholders) return null;
  return (
    <section aria-labelledby="team-heading">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id="team-heading" className="text-[17px] font-semibold tracking-[-0.01em] text-fg">
          Research team
        </h2>
        <p className="text-[13px] text-fg-subtle tabular">
          {views.length ? [working && `${working} working`, `${done} of ${views.length} done`].filter(Boolean).join(' · ') : 'Waiting for the plan'}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {views.map((v) => (
          <AgentCard
            key={v.state.id}
            jobId={job.id}
            state={v.state}
            brief={v.brief}
            index={v.index}
            jobLive={jobLive}
            offline={offline}
            showThinking={showThinking}
            searchesPerAgent={job.request.searchesPerAgent}
            webSearch={job.request.webSearch}
            onOpen={onOpen}
          />
        ))}
        {Array.from({ length: placeholders }, (_, i) => (
          <PlaceholderCard key={i} index={i} />
        ))}
      </div>
    </section>
  );
}
