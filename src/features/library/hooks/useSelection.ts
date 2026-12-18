/** Multi-select state for a list of items in display order (see logic/selection.ts). */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applySelectionClick, pruneSelection, splitKeys } from '../logic/selection';
import type { SelectEvent } from './useCardInteractions';

export function useSelection(order: readonly string[]) {
  const [mode, setMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const anchor = useRef<string | null>(null);
  /** Entered with the "Select" button: stay in selection mode even with nothing selected. */
  const explicit = useRef(false);
  const state = useRef({ order, selected });
  state.current = { order, selected };

  // Forget items that disappeared (moved away, trashed, filtered out).
  useEffect(() => {
    setSelected((s) => pruneSelection(s, order));
  }, [order]);

  const exit = useCallback(() => {
    setSelected(new Set());
    setMode(false);
    anchor.current = null;
    explicit.current = false;
  }, []);

  const change = useCallback(
    (key: string, value: boolean, e?: SelectEvent) => {
      const { order: o, selected: s } = state.current;
      const res = applySelectionClick(s, o, anchor.current, key, { range: !!e?.shiftKey, value: e?.shiftKey ? undefined : value });
      anchor.current = res.anchor;
      if (!res.selected.size && !explicit.current) {
        exit();
        return;
      }
      setSelected(res.selected);
      setMode(true);
    },
    [exit],
  );

  const enter = useCallback(() => {
    explicit.current = true;
    setMode(true);
  }, []);

  const selectAll = useCallback(() => {
    setSelected(new Set(state.current.order));
    setMode(true);
  }, []);

  const items = useMemo(() => splitKeys(selected), [selected]);

  return { mode, selected, count: selected.size, items, change, enter, exit, selectAll };
}

export type Selection = ReturnType<typeof useSelection>;
