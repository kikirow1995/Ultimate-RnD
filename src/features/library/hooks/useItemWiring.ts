/**
 * Stable per-item callbacks for cards (so memoised cards only re-render when their own
 * selected state changes) and drag payloads that carry the whole selection.
 */
import { useCallback, useMemo, useRef } from 'react';
import { ROOT_ID, type ID } from '@/types';
import type { ItemWiring } from '../components/Collections';
import type { DragPayload } from '../logic/dnd';
import { splitKeys } from '../logic/selection';
import type { SelectEvent } from './useCardInteractions';
import type { Selection } from './useSelection';

export function useItemWiring(selection: Selection, docFolder: ReadonlyMap<ID, ID>, hoverSelect: boolean): ItemWiring {
  const latest = useRef({ selection, docFolder });
  latest.current = { selection, docFolder };
  const selectFns = useRef(new Map<string, (v: boolean, e?: SelectEvent) => void>());
  const dragFns = useRef(new Map<string, () => DragPayload>());

  const onSelect = useCallback((key: string) => {
    let fn = selectFns.current.get(key);
    if (!fn) {
      fn = (v, e) => latest.current.selection.change(key, v, e);
      selectFns.current.set(key, fn);
    }
    return fn;
  }, []);

  const dragPayload = useCallback((key: string) => {
    let fn = dragFns.current.get(key);
    if (!fn) {
      fn = () => {
        const { selection: s, docFolder: where } = latest.current;
        const keys = s.selected.has(key) && s.selected.size > 1 ? [...s.selected] : [key];
        const { docIds, folderIds } = splitKeys(keys);
        return { docIds, folderIds, docFolderIds: docIds.map((id) => where.get(id) ?? ROOT_ID) };
      };
      dragFns.current.set(key, fn);
    }
    return fn;
  }, []);

  const { mode, selected } = selection;
  return useMemo(
    () => ({ mode, isSelected: (k: string) => selected.has(k), onSelect, dragPayload, hoverSelect }),
    [mode, selected, onSelect, dragPayload, hoverSelect],
  );
}
