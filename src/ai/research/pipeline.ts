/**
 * Runs one job through its phases. `job.phase` names the phase in progress and everything
 * before it is already saved, so a resumed job picks up where it stopped: the plan and the
 * finished agents' findings are reused, unfinished agents run again, an unfinished draft is
 * written again from scratch, and a document that was already saved is never saved twice.
 */
import { isUpdate } from '@/lib/updating';
import type { Job, JobPhase } from '@/types';
import type { JobContext } from './context';
import { deepenFinalizePhase } from './phases/deepen';
import { finalizePhase } from './phases/finalize';
import { updateFinalizePhase } from './phases/update';
import { planPhase } from './phases/plan';
import { researchPhase } from './phases/research';
import { reviewPhase } from './phases/review';
import { writePhase } from './phases/write';

const ORDER: JobPhase[] = ['plan', 'research', 'write', 'review', 'finalize'];

/** True while the job has not yet got past `phase`. */
const pending = (job: Job, phase: JobPhase) => ORDER.indexOf(job.phase ?? 'plan') <= ORDER.indexOf(phase);

const hasFindings = (job: Job) => job.agents.some((a) => a.status === 'done' && !!a.findings);

export async function runPipeline(ctx: JobContext): Promise<void> {
  const { job } = ctx;
  if (!job.plan) await planPhase(ctx);
  ctx.checkpoint();
  if (pending(job, 'research') || !hasFindings(job)) await researchPhase(ctx);
  ctx.checkpoint();
  if (pending(job, 'write') || !job.draft?.trim()) await writePhase(ctx);
  ctx.checkpoint();
  if (pending(job, 'review')) await reviewPhase(ctx);
  ctx.checkpoint();
  const finish = isUpdate(job) ? updateFinalizePhase : job.kind === 'deepen' ? deepenFinalizePhase : finalizePhase;
  await finish(ctx);
}
