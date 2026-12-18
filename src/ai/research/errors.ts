/**
 * Errors the research pipeline raises on purpose, already phrased for people, plus the
 * helpers that tell a cancelled run apart from a failed one.
 */
import { describeError, isAbortError, type FriendlyError } from '@/ai/client';

/** A failure the pipeline detected itself (no findings, refusal, empty draft…). */
export class PipelineError extends Error {
  readonly friendly: FriendlyError;

  constructor(friendly: FriendlyError) {
    super(friendly.message);
    this.name = 'PipelineError';
    this.friendly = friendly;
  }
}

/** Any error as words a non-developer understands. */
export function toFriendly(err: unknown): FriendlyError {
  return err instanceof PipelineError ? err.friendly : describeError(err);
}

/** Why a run was stopped from outside: the user cancelled it, or deleted its record. */
export type StopReason = 'cancelled' | 'deleted';

/** True when `err` is the run being stopped rather than something going wrong. */
export function isStop(err: unknown, signal: AbortSignal): boolean {
  return signal.aborted || isAbortError(err);
}

/** The error thrown at checkpoints once a run has been stopped. */
export function stopError(): Error {
  return new DOMException('The research run was stopped.', 'AbortError');
}
