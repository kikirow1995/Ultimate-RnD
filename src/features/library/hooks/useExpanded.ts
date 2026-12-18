/** A set of expanded folder ids, optionally persisted in localStorage. */
import { useCallback, useEffect, useState } from 'react';
import type { ID } from '@/types';

function load(key: string | undefined): Set<ID> {
  if (!key) return new Set();
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function useExpanded(storageKey?: string, initial?: Iterable<ID>) {
  const [expanded, setExpanded] = useState<Set<ID>>(() => {
    const s = load(storageKey);
    for (const id of initial ?? []) s.add(id);
    return s;
  });

  useEffect(() => {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify([...expanded].slice(-500)));
    } catch {
      /* storage full or unavailable: keep it in memory */
    }
  }, [expanded, storageKey]);

  const toggle = useCallback((id: ID, open?: boolean) => {
    setExpanded((s) => {
      const want = open ?? !s.has(id);
      if (want === s.has(id)) return s;
      const next = new Set(s);
      if (want) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const expandAll = useCallback((ids: Iterable<ID>) => {
    setExpanded((s) => {
      let changed = false;
      const next = new Set(s);
      for (const id of ids) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      return changed ? next : s;
    });
  }, []);

  return { expanded, toggle, expandAll };
}
