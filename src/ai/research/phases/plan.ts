/**
 * PLAN: the lead model reads the request (and, for a follow-up, the existing document) and
 * returns the outline plus exactly `request.agents` briefs. Its reasoning streams into the
 * runtime store so Mission Control can show the plan forming.
 */
import { callStructured } from '@/ai/call';
import { runtime } from '@/stores/runtime';
import { attemptTwice, modelName, type JobContext } from '../context';
import { isUpdate } from '@/lib/updating';
import { describeExisting, describeForCheck, requireAppendTarget } from '../existing';
import { PLANNER_SYSTEM, planUserContent } from '../prompts/plan';
import { normalizePlan, planSchema } from '../schemas';

export async function planPhase(ctx: JobContext): Promise<void> {
  const { job, request } = ctx;
  ctx.enter('planning', 'plan');
  runtime().resetLeadThinking(ctx.id);
  ctx.detail('Planning the research');
  ctx.log('info', `Planning the research with ${modelName(request.models.lead)}`);
  await ctx.save();

  const update = isUpdate(job);
  const target = job.kind === 'deepen' ? await requireAppendTarget(request.append?.docId) : undefined;
  const existing = target && (update ? describeForCheck(target) : describeExisting(target));
  const content = planUserContent({ request, now: new Date(), existing });
  const { data, result } = await attemptTwice(ctx, 'The planner', () =>
    callStructured({
      kind: 'plan',
      jobId: ctx.id,
      model: request.models.lead,
      effort: request.effort,
      maxTokens: 64_000,
      system: PLANNER_SYSTEM,
      messages: [{ role: 'user', content }],
      schema: planSchema,
      schemaName: 'research_plan',
      signal: ctx.signal,
      onThinking: (delta) => runtime().appendLeadThinking(ctx.id, delta),
      onRestart: () => runtime().resetLeadThinking(ctx.id),
      ...ctx.notices('The planner'),
    }),
  );
  ctx.addUsage(result.usage);

  const plan = normalizePlan(data, request);
  job.plan = plan;
  // An update goes by the name of its document.
  if (!update) {
    job.title = plan.title;
    job.emoji = plan.emoji;
  }
  job.agents = plan.agents.map((a) => ({ id: a.id, status: 'waiting', searches: [], sourceUrls: [] }));
  ctx.enter('researching', 'research');
  ctx.log('success', `Plan ready: ${plan.agents.length} ${plan.agents.length === 1 ? 'agent' : 'agents'}, ${plan.outline.length} sections`);
  await ctx.save();
}
