/**
 * Whether the viewer's Claude plan can be used here, for the screens that depend on it.
 * Finding out asks them nothing: Claude asks for their permission the first time the app
 * really sends something.
 */
import { create } from 'zustand';
import { HOSTED } from '@/lib/hosted';
import { claudeFor, type Sample } from './claude';

export type PlanStatus =
  /** Still finding out. Treated as connected: a request waits for the answer. */
  | 'checking'
  | 'ready'
  /** They said no when Claude asked. It asks again after a reload. */
  | 'declined'
  /** Not opened in Claude, not signed in, or switched off for their account. */
  | 'unavailable';

interface PlanState {
  status: PlanStatus;
  /** Claude can search the web from here. */
  webSearch: boolean;
}

export const usePlan = create<PlanState>()(() => ({ status: 'checking', webSearch: true }));

let connecting: Promise<Sample | null> | undefined;

/** The function that asks Claude, or null where there is none. */
export function connectPlan(): Promise<Sample | null> {
  return (connecting ??= connect());
}

async function connect(): Promise<Sample | null> {
  const sample = await claudeFor('sample');
  if (!sample) {
    usePlan.setState({ status: 'unavailable' });
    return null;
  }
  const limits = await sample.limits().catch(() => null);
  usePlan.setState({ status: 'ready', webSearch: !!limits?.webSearch });
  return sample;
}

/** Claude turned a request down for good (for as long as the page is open). */
export function planLost(status: 'declined' | 'unavailable'): void {
  usePlan.setState({ status });
}

export const planUsable = (status: PlanStatus): boolean => status === 'checking' || status === 'ready';

if (HOSTED && typeof window !== 'undefined') void connectPlan();
