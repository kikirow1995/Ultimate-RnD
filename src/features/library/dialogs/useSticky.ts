import { useState } from 'react';

/** The last non-null value, so a dialog keeps its content while its closing animation plays. */
export function useSticky<T>(value: T | null): T | null {
  const [last, setLast] = useState<T | null>(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}
