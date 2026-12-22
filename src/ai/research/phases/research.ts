/**
 * RESEARCH: every agent works its brief at the same time (the global limiter in
 * src/ai/call.ts throttles the requests). Searches, results and fetches update the job
 * and the live runtime store as they happen; each agent's cited answer becomes findings
 * text with [n] markers that point at the job-wide source registry.
 *
 * An agent that fails is retried once; one that Claude declines is marked 'declined'.
 * The run only fails when no agent produced findings. On resume, agents that already
 * finished keep their findings and only the others run again.
 */
import { callClaude, type CallOptions, type CallResult, type FoundSource } from '@/ai/call';
import type { FriendlyError } from '@/ai/client';
import { isCutOff, resumable } from '@/ai/transport/blocks';
import { HOSTED } from '@/lib/hosted';
import { liveModelInfo } from '@/lib/modelsLive';
import { domainOf, truncate } from '@/lib/utils';
import { runtime } from '@/stores/runtime';
import type { AgentBrief, AgentState, ResearchPlan } from '@/types';
import { scanCitations } from '../citations';
import type { JobContext } from '../context';
import { isStop, PipelineError, stopError, toFriendly } from '../errors';
import { fetchBudget } from '../prompts/plan';
import { CUT_OFF_REPORT_NOTE, RESEARCHER_SYSTEM, researchUserContent, WRITE_UP_NOW } from '../prompts/research';
import { extractFindings, type Findings } from '../sources';

/** Shorter answers are treated as a failed attempt. */
const MIN_FINDINGS_CHARS = 120;
/** Errors that every other agent will hit too: no point retrying. */
const FATAL_KINDS = new Set<FriendlyError['kind']>(['no_key', 'auth', 'permission', 'billing', 'plan_limit', 'not_found', 'storage']);
/** Room for an agent's reasoning, searches and report. A ceiling, not a cost: only what is written is billed. */
const AGENT_MAX_TOKENS = 64_000;
/** The most text one opened page may add to an agent's context. */
const PAGE_TOKENS = 25_000;

const isFinished = (a: AgentState) => (a.status === 'done' && !!a.findings) || a.status === 'declined';

export async function researchPhase(ctx: JobContext): Promise<void> {
  const plan = ctx.job.plan;
  if (!plan) throw new Error('Research needs a plan');
  ctx.job.agents = plan.agents.map(
    (b) => ctx.job.agents.find((a) => a.id === b.id) ?? { id: b.id, status: 'waiting', searches: [], sourceUrls: [] },
  );
  const todo = ctx.job.agents.filter((a) => !isFinished(a));
  const reused = ctx.job.agents.length - todo.length;
  ctx.enter('researching', 'research');
  if (reused && todo.length) ctx.log('info', `Reusing findings from ${reused} finished ${reused === 1 ? 'agent' : 'agents'}; ${todo.length} will run again`);
  updateProgress(ctx);
  await ctx.save();

  const failures: FriendlyError[] = [];
  const briefs = new Map(plan.agents.map((b) => [b.id, b]));
  const runs = await Promise.allSettled(todo.map((state) => runAgent(ctx, plan, briefs.get(state.id)!, state, failures)));
  ctx.checkpoint();
  const crash = runs.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (crash) throw crash.reason;
  // On the viewer's own plan these end the run here, with the finished agents' work kept: resuming
  // it later sends out only the others. (Limits reset; going on without them would waste the rest.)
  const blocked = HOSTED && failures.find((f) => FATAL_KINDS.has(f.kind) || f.kind === 'rate_limit');
  if (blocked) throw new PipelineError(blocked);

  const finished = ctx.job.agents.filter((a) => a.status === 'done' && a.findings);
  if (!finished.length) throw noFindings(ctx.job.agents, failures);
  const cited = new Set(finished.flatMap((a) => scanCitations(a.findings ?? ''))).size;
  ctx.log(
    'success',
    `Research complete: ${finished.length} of ${ctx.job.agents.length} agents reported${ctx.request.webSearch ? `, citing ${cited} ${cited === 1 ? 'source' : 'sources'}` : ''}`,
  );
  ctx.enter('writing', 'write');
  await ctx.save();
}

function updateProgress(ctx: JobContext): void {
  const total = ctx.job.agents.length;
  const done = ctx.job.agents.filter((a) => a.status !== 'waiting' && a.status !== 'running').length;
  ctx.detail(done === 0 ? `${total} ${total === 1 ? 'agent is' : 'agents are'} researching` : `${done} of ${total} agents finished`);
}

function addUrl(state: AgentState, url: string): void {
  if (!state.sourceUrls.includes(url)) state.sourceUrls.push(url);
}

async function runAgent(ctx: JobContext, plan: ResearchPlan, brief: AgentBrief, state: AgentState, failures: FriendlyError[]): Promise<void> {
  const rt = runtime();
  state.status = 'running';
  state.startedAt = Date.now();
  state.finishedAt = undefined;
  state.error = undefined;
  state.findings = undefined;
  state.searches = [];
  state.sourceUrls = [];
  state.fetches = 0;
  rt.patchAgent(ctx.id, brief.id, { activity: 'Getting started', thinking: '', text: '', lastResults: [] });
  ctx.log('info', `${brief.name} started: ${truncate(brief.focus, 120)}`, brief.id);
  updateProgress(ctx);

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      ctx.checkpoint();
      const call = agentCall(ctx, plan, brief, state);
      const result = await callClaude(call);
      ctx.addUsage(result.usage, state);
      if (result.refused) {
        state.status = 'declined';
        state.error = 'Claude declined this part of the research.';
        ctx.log('warn', `${brief.name}: Claude declined this part of the research`, brief.id);
        break;
      }
      const findings = await finishReport(ctx, brief, state, call, result);
      findings.urls.forEach((url) => addUrl(state, url));
      if (findings.text.length < MIN_FINDINGS_CHARS) throw noReport('The agent finished without writing up what it found.');
      state.findings = findings.text;
      state.status = 'done';
      const cites = scanCitations(findings.text).length;
      ctx.log('success', `${brief.name} finished${ctx.request.webSearch ? ` with ${cites} cited ${cites === 1 ? 'source' : 'sources'}` : ''}`, brief.id);
      break;
    } catch (err) {
      if (isStop(err, ctx.signal)) {
        state.status = 'cancelled';
        throw stopError();
      }
      const friendly = toFriendly(err);
      if (attempt === 1 && friendly.retryable && !FATAL_KINDS.has(friendly.kind) && !HOSTED) {
        ctx.log('warn', `${brief.name} hit a problem (${friendly.message}) and is trying again`, brief.id);
        rt.patchAgent(ctx.id, brief.id, { activity: 'Trying again', thinking: '', text: '' });
        continue;
      }
      failures.push(friendly);
      state.status = 'error';
      state.error = friendly.message;
      ctx.log('error', `${brief.name} couldn’t finish: ${friendly.message}`, brief.id);
    }
  }

  state.finishedAt = Date.now();
  rt.patchAgent(ctx.id, brief.id, { activity: state.status === 'done' ? 'Finished' : state.status === 'declined' ? 'Declined' : 'Stopped' });
  updateProgress(ctx);
  await ctx.save();
}

const noReport = (message: string) => new PipelineError({ kind: 'unknown', title: 'No report', message, retryable: true });

/**
 * The agent's findings. An agent that ran out of room before starting its report is asked
 * once more, in the same conversation, to write up what it has; a report that was cut off
 * says so, so the writer doesn't take the missing sections for "nothing found".
 */
async function finishReport(ctx: JobContext, brief: AgentBrief, state: AgentState, call: CallOptions, result: CallResult): Promise<Findings> {
  let findings = extractFindings(result, ctx.registry, brief.id);
  if (!isCutOff(result.stopReason)) return findings;
  let last = result;
  const turn = findings.hasReport || result.stopReason !== 'max_tokens' ? [] : resumable(result.content);
  if (turn.length) {
    ctx.log('info', `${brief.name} ran out of room, so it is writing up what it has so far`, brief.id);
    runtime().patchAgent(ctx.id, brief.id, { activity: 'Writing up its findings' });
    last = await callClaude({
      ...call,
      messages: [...call.messages, { role: 'assistant', content: turn }, { role: 'user', content: WRITE_UP_NOW }],
    });
    ctx.addUsage(last.usage, state);
    // Read together with the first part: the report may cite pages opened there.
    if (!last.refused) findings = extractFindings({ ...last, content: [...turn, ...last.content] }, ctx.registry, brief.id);
  }
  if (!findings.hasReport) throw noReport('The agent ran out of room before it could write up what it found.');
  return isCutOff(last.stopReason) ? { ...findings, text: `${findings.text}\n\n${CUT_OFF_REPORT_NOTE}` } : findings;
}

function agentCall(ctx: JobContext, plan: ResearchPlan, brief: AgentBrief, state: AgentState): CallOptions {
  const { request } = ctx;
  const rt = runtime();
  const searches = Math.max(1, Math.round(request.searchesPerAgent));
  const fetches = fetchBudget(searches);
  // Every page an agent opens stays in its context: on a small context window they must share half of it.
  const pageTokens = Math.min(PAGE_TOKENS, Math.floor(liveModelInfo(request.models.research).contextWindow / 2 / fetches));
  return {
    kind: 'research',
    jobId: ctx.id,
    model: request.models.research,
    effort: request.effort,
    maxTokens: AGENT_MAX_TOKENS,
    maxContinuations: Math.max(6, Math.ceil((searches + fetches) / 3)),
    system: RESEARCHER_SYSTEM,
    messages: [{ role: 'user', content: researchUserContent({ request, plan, brief, now: new Date() }) }],
    web: request.webSearch
      ? { search: { maxUses: searches }, ...(request.webFetch ? { fetch: { maxUses: fetches, maxContentTokens: pageTokens } } : {}) }
      : undefined,
    signal: ctx.signal,
    onThinking: (delta) => rt.appendAgent(ctx.id, brief.id, 'thinking', delta),
    onText: (delta) => rt.appendAgent(ctx.id, brief.id, 'text', delta),
    onRestart: () => rt.patchAgent(ctx.id, brief.id, { text: '', thinking: '' }),
    onStatus: (status) => {
      if (status === 'queued') rt.patchAgent(ctx.id, brief.id, { activity: 'Waiting for a free slot' });
    },
    onSearchQuery: (query) => {
      const q = query.trim();
      state.searches.push({ query: q, at: Date.now() });
      rt.patchAgent(ctx.id, brief.id, { activity: `Searching “${truncate(q, 60)}”` });
      ctx.log('info', `${brief.name} searched “${truncate(q, 90)}”`, brief.id);
    },
    onSearchResults: (results: FoundSource[], query?: string) => {
      const q = query?.trim();
      const pending = state.searches.filter((s) => s.results === undefined);
      const event = (q ? pending.findLast((s) => s.query === q) : undefined) ?? pending[pending.length - 1];
      if (event) event.results = results.length;
      for (const r of results) {
        const src = ctx.registry.add(r, brief.id);
        if (src) addUrl(state, src.url);
      }
      rt.patchAgent(ctx.id, brief.id, {
        activity: results.length ? `Reading ${results.length} results` : 'No results, refining the search',
        lastResults: results.slice(0, 6).map((r) => ({ title: r.title || domainOf(r.url), url: r.url })),
      });
      ctx.saveSoon();
    },
    onFetch: (url) => {
      state.fetches = (state.fetches ?? 0) + 1;
      const src = ctx.registry.add({ url, title: '' }, brief.id);
      if (src) addUrl(state, src.url);
      rt.patchAgent(ctx.id, brief.id, { activity: `Reading ${domainOf(url)}` });
      ctx.log('info', `${brief.name} read a page on ${domainOf(url)}`, brief.id);
    },
    ...ctx.notices(brief.name, brief.id),
  };
}

function noFindings(agents: AgentState[], failures: FriendlyError[]): PipelineError {
  if (agents.length && agents.every((a) => a.status === 'declined')) {
    return new PipelineError({
      kind: 'refusal',
      title: 'Claude declined this research',
      message: 'Claude declined to research this topic. Try rephrasing the request, or choose a different research model.',
      retryable: false,
    });
  }
  const fatal = failures.find((f) => FATAL_KINDS.has(f.kind));
  if (fatal) return new PipelineError(fatal);
  const first = failures[0];
  return new PipelineError({
    kind: first?.kind ?? 'unknown',
    title: 'The research agents came back empty',
    message: `None of the research agents could finish. ${first?.message ?? 'Try again in a moment.'}`,
    retryable: true,
  });
}
