/**
 * Ephemeral, high-frequency state for research runs that are executing in this tab:
 * streaming text, the agents' current activity, the live draft. It is NOT persisted -
 * the job runner writes milestones to IndexedDB (Job records) and the UI combines both.
 *
 * Select narrowly to avoid re-rendering on every token, e.g.
 *   const draft = useRuntime((s) => s.jobs[jobId]?.draft ?? '');
 *
 * Agents stream a few hundred pieces of text a second between them, so theirs is gathered and
 * applied together a few times a second.
 */
import { create } from 'zustand';

export interface AgentLive {
  /** What the agent is doing right now, e.g. 'Searching "solid-state battery cost"'. */
  activity: string;
  /** Latest summarised reasoning (rolling, capped). */
  thinking: string;
  /** The agent's report text as it streams. */
  text: string;
  /** Titles of results from the latest search, for the live feed. */
  lastResults: { title: string; url: string }[];
}

export interface JobLive {
  /** Current human-readable step, e.g. "Writing section 3 of 7". */
  detail: string;
  agents: Record<string, AgentLive>;
  /** The writer's document as it streams. */
  draft: string;
  /** Writer / planner reasoning summary (rolling, capped). */
  leadThinking: string;
  /** Running in this tab right now (vs. restored from storage). */
  attached: boolean;
}

const THINKING_CAP = 1800;
const TEXT_CAP = 60_000;
/** How often streamed agent text reaches the store. */
const FLUSH_MS = 150;

const emptyAgent = (): AgentLive => ({ activity: 'Waiting', thinking: '', text: '', lastResults: [] });
const emptyJob = (): JobLive => ({ detail: '', agents: {}, draft: '', leadThinking: '', attached: true });

interface RuntimeStore {
  jobs: Record<string, JobLive>;
  ensure: (jobId: string) => void;
  setDetail: (jobId: string, detail: string) => void;
  patchAgent: (jobId: string, agentId: string, patch: Partial<AgentLive>) => void;
  appendAgent: (jobId: string, agentId: string, field: 'thinking' | 'text', delta: string) => void;
  setDraft: (jobId: string, draft: string) => void;
  appendDraft: (jobId: string, delta: string) => void;
  appendLeadThinking: (jobId: string, delta: string) => void;
  resetLeadThinking: (jobId: string) => void;
  detach: (jobId: string) => void;
  clear: (jobId: string) => void;
}

const tail = (s: string, cap: number) => (s.length > cap ? s.slice(s.length - cap) : s);

export const useRuntime = create<RuntimeStore>()((set) => {
  const upd = (jobId: string, fn: (j: JobLive) => JobLive) =>
    set((s) => ({ jobs: { ...s.jobs, [jobId]: fn(s.jobs[jobId] ?? emptyJob()) } }));

  /** Text that has streamed in since the last flush: job id → agent id → its new text. */
  const incoming = new Map<string, Map<string, { thinking: string; text: string }>>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!incoming.size) return;
    const batch = [...incoming];
    incoming.clear();
    set((s) => {
      const jobs = { ...s.jobs };
      for (const [jobId, agents] of batch) {
        const job = jobs[jobId] ?? emptyJob();
        const next = { ...job.agents };
        for (const [agentId, more] of agents) {
          const a = next[agentId] ?? emptyAgent();
          next[agentId] = {
            ...a,
            thinking: more.thinking ? tail(a.thinking + more.thinking, THINKING_CAP) : a.thinking,
            text: more.text ? tail(a.text + more.text, TEXT_CAP) : a.text,
          };
        }
        jobs[jobId] = { ...job, agents: next };
      }
      return { jobs };
    });
  };

  return {
    jobs: {},
    ensure: (jobId) => upd(jobId, (j) => ({ ...j, attached: true })),
    setDetail: (jobId, detail) => upd(jobId, (j) => ({ ...j, detail })),
    patchAgent: (jobId, agentId, patch) => {
      flush(); // what streamed before the change goes in before it
      upd(jobId, (j) => ({ ...j, agents: { ...j.agents, [agentId]: { ...(j.agents[agentId] ?? emptyAgent()), ...patch } } }));
    },
    appendAgent: (jobId, agentId, field, delta) => {
      let agents = incoming.get(jobId);
      if (!agents) incoming.set(jobId, (agents = new Map()));
      let more = agents.get(agentId);
      if (!more) agents.set(agentId, (more = { thinking: '', text: '' }));
      more[field] += delta;
      timer ??= setTimeout(flush, FLUSH_MS);
    },
    setDraft: (jobId, draft) => upd(jobId, (j) => ({ ...j, draft })),
    appendDraft: (jobId, delta) => upd(jobId, (j) => ({ ...j, draft: j.draft + delta })),
    appendLeadThinking: (jobId, delta) => upd(jobId, (j) => ({ ...j, leadThinking: tail(j.leadThinking + delta, THINKING_CAP) })),
    resetLeadThinking: (jobId) => upd(jobId, (j) => ({ ...j, leadThinking: '' })),
    detach: (jobId) => {
      flush();
      upd(jobId, (j) => ({ ...j, attached: false }));
    },
    clear: (jobId) => {
      incoming.delete(jobId);
      set((s) => {
        const next = { ...s.jobs };
        delete next[jobId];
        return { jobs: next };
      });
    },
  };
});

export const runtime = () => useRuntime.getState();
