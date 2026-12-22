/**
 * Whether the app can ask Claude: with an API key, or inside Claude with the viewer's own plan.
 */
import { planUsable, usePlan } from '@/hosted/plan';
import { HOSTED } from '@/lib/hosted';
import { getApiKey, useApiKey } from './apiKey';

export function isConnected(): boolean {
  return HOSTED ? planUsable(usePlan.getState().status) : !!getApiKey();
}

export function useConnected(): boolean {
  const key = useApiKey();
  const plan = usePlan((s) => planUsable(s.status));
  return HOSTED ? plan : !!key;
}

/** What to say when it can't, in one place for every screen that asks Claude for something. */
export const CONNECT_COPY = HOSTED
  ? {
      title: 'Claude isn’t available here',
      /** "… to edit with AI." */
      to: (what: string) => `Claude can’t be reached from here right now, so you can’t ${what}.`,
      message: 'Settings → Your Claude plan says why, and what to do about it.',
      action: 'See why',
    }
  : {
      title: 'Connect your Claude account',
      to: (what: string) => `Connect your Claude account to ${what}.`,
      message: 'Add your Claude API key in Settings to use AI features.',
      action: 'Open Settings',
    };
