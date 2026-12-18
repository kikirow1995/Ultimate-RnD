import { useState } from 'react';

/**
 * True from the first time `when` is true. Lets a lazily loaded sheet stay mounted after it
 * closes, so its exit animation plays and it opens instantly the next time.
 */
export function useMountedOnce(when: boolean): boolean {
  const [mounted, setMounted] = useState(when);
  if (when && !mounted) setMounted(true);
  return mounted || when;
}
