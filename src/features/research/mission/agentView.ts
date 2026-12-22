/**
 * How one agent should read on screen, from its persisted state, its brief and (when the
 * run is attached to this tab) its live activity.
 */
import type { AgentBrief, AgentState, AgentStatus, Job } from '@/types';
import type { BadgeTone } from '@/components/ui';
import { OFFLINE_DETAIL } from '../lib/progress';

export interface AgentView {
  state: AgentState;
  brief?: AgentBrief;
  index: number;
}

/** Agents with their briefs, in plan order. */
export function agentViews(job: Pick<Job, 'agents' | 'plan'>): AgentView[] {
  const briefs = job.plan?.agents ?? [];
  return job.agents.map((state, index) => ({ state, brief: briefs.find((b) => b.id === state.id) ?? briefs[index], index }));
}

export type DisplayStatus = AgentStatus | 'paused';

/** A "running" agent in a run that is no longer going is shown as paused. */
export const displayStatus = (status: AgentStatus, jobLive: boolean): DisplayStatus => (status === 'running' && !jobLive ? 'paused' : status);

export const AGENT_STATUS: Record<DisplayStatus, { label: string; tone: BadgeTone }> = {
  waiting: { label: 'Waiting', tone: 'neutral' },
  running: { label: 'Working', tone: 'accent' },
  paused: { label: 'Paused', tone: 'warning' },
  done: { label: 'Done', tone: 'success' },
  error: { label: 'Failed', tone: 'danger' },
  declined: { label: 'Declined', tone: 'danger' },
  cancelled: { label: 'Stopped', tone: 'neutral' },
};

/** The orb's status (orbs know nothing about pauses). */
export const orbStatus = (s: DisplayStatus): AgentStatus => (s === 'paused' ? 'waiting' : s);

export const agentName = (v: AgentView): string => v.brief?.name ?? `Agent ${v.index + 1}`;

/** A closing sentence that only says to wait or try again ("Check your connection and try again." says more). */
const RETRY_ADVICE = /([.!?…]\s+)(?:Please try|Please wait|Try again|Wait a (?:moment|minute))\b[^.!?]*[.!?]?\s*$/;

/**
 * An agent's error without its closing advice to try again: agents can't be retried one by one,
 * and the run's own panel offers that for the whole run.
 */
export function agentError(message: string): string {
  return message.replace(RETRY_ADVICE, '$1').trim();
}

/** One line about what the agent is doing (or did). */
export function activityLine(state: AgentState, status: DisplayStatus, live: { activity?: string } | undefined, offline = false): string {
  if (status === 'running') {
    if (offline) return OFFLINE_DETAIL;
    if (live?.activity && live.activity !== 'Waiting') return live.activity;
    const q = state.searches.at(-1)?.query;
    return q ? `Searching: “${q}”` : 'Getting started';
  }
  switch (status) {
    case 'waiting':
      return 'Waiting for a free slot';
    case 'paused':
      return 'Paused. Resume the run to continue.';
    case 'done': {
      const n = state.sourceUrls.length;
      return `Finished with ${n} ${n === 1 ? 'source' : 'sources'}`;
    }
    case 'error':
      return state.error ? agentError(state.error) : 'Ran into a problem';
    case 'declined':
      return state.error || 'Declined this part of the research';
    case 'cancelled':
      return 'Stopped before finishing';
  }
}

/** The tail of the agent's reasoning, trimmed to a word boundary. */
export function thinkingTail(text: string, max = 200): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(t.length - max);
  const space = cut.indexOf(' ');
  return `…${space > 0 && space < 40 ? cut.slice(space + 1) : cut}`;
}
