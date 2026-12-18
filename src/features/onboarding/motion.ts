import { useReducedMotion } from 'motion/react';
import { useSettings } from '@/stores/settings';

/** The easing used across onboarding: quick out, soft landing. */
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/** True when the system or the app's own "Reduce motion" setting asks for less movement. */
export function useCalmMotion(): boolean {
  const system = useReducedMotion();
  const app = useSettings((s) => s.reduceMotion);
  return Boolean(system) || app;
}
