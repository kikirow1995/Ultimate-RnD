// STUB — to be replaced by the AI-engine agent (A1). Keep the export names and signatures.
/**
 * The research job runner. Jobs live in IndexedDB (db.jobs); live streaming state lives in
 * the runtime store (src/stores/runtime.ts). Several jobs can run at once; API requests
 * share the global concurrency limit.
 */
import type { ID, ResearchRequest } from '@/types';

/** Create a job and start it. Resolves with the job id as soon as it is saved. */
export async function startResearch(req: ResearchRequest): Promise<ID> {
  void req;
  throw new Error('not implemented');
}

/**
 * "Go deeper": research a follow-up question and append new sections (and sources) to an
 * existing document. A version snapshot is saved first.
 */
export async function startDeepen(docId: ID, req: ResearchRequest): Promise<ID> {
  void docId;
  void req;
  throw new Error('not implemented');
}

export async function cancelJob(id: ID): Promise<void> {
  void id;
}

/** Continue an interrupted or failed job, reusing finished agents' findings. */
export async function resumeJob(id: ID): Promise<void> {
  void id;
}

/** Start a fresh job with the same request. */
export async function retryJob(id: ID): Promise<ID> {
  void id;
  throw new Error('not implemented');
}

/** Delete a finished job record (never its document). */
export async function deleteJob(id: ID): Promise<void> {
  void id;
}

export function isJobRunning(id: ID): boolean {
  void id;
  return false;
}

/**
 * Call once at startup: marks jobs left running by a previous session as "interrupted"
 * and auto-resumes them when settings.autoResume is on.
 */
export function initJobRunner(): void {}
