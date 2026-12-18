/**
 * HTML5 drag and drop for the library (desktop): cards are drag sources; folder cards,
 * breadcrumbs and the sidebar tree are drop targets. Files dragged in from the operating
 * system can be dropped on folders to import them there.
 */
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { useMediaQuery } from '@/lib/hooks';
import { haptic } from '@/pwa/system';
import type { ID } from '@/types';
import {
  DRAG_MIME,
  decodePayload,
  dropVerdict,
  encodePayload,
  getCurrentDrag,
  isFileDrag,
  setCurrentDrag,
  type DragPayload,
  type DropContext,
  type DropVerdict,
} from '../logic/dnd';
import { moveItems } from '../ops';

/** Drag and drop only where a mouse or trackpad is the main pointer. */
export const useCanDrag = () => useMediaQuery('(hover: hover) and (pointer: fine)');

export interface DragLook {
  title: string;
  emoji?: string;
  kind: 'doc' | 'folder';
}

/** A small floating card used as the drag image ("3 items" when dragging a selection). */
function showDragImage(e: DragEvent, look: DragLook, count: number) {
  const el = document.createElement('div');
  el.className =
    'fixed -top-[1000px] -left-[1000px] z-[200] flex max-w-[280px] items-center gap-2.5 rounded-[14px] border border-line-strong bg-surface py-2 pr-3 pl-2.5 text-[13.5px] font-semibold text-fg shadow-pop';
  const icon = document.createElement('span');
  icon.className = 'grid size-7 shrink-0 place-items-center rounded-lg bg-surface-2 text-[16px]';
  icon.textContent = look.emoji || (look.kind === 'folder' ? '📁' : '📄');
  const label = document.createElement('span');
  label.className = 'min-w-0 truncate';
  label.textContent = count > 1 ? `${count} items` : look.title;
  el.append(icon, label);
  if (count > 1) {
    const badge = document.createElement('span');
    badge.className = 'grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-bold text-on-accent';
    badge.textContent = String(count);
    el.append(badge);
  }
  document.body.appendChild(el);
  e.dataTransfer.setDragImage(el, 18, 18);
  setTimeout(() => el.remove(), 0);
}

/** Props that make an element draggable as library items. */
export function useDragSource(getPayload: () => DragPayload, look: DragLook, enabled: boolean) {
  const [dragging, setDragging] = useState(false);
  const onDragStart = useCallback(
    (e: DragEvent) => {
      const payload = getPayload();
      setCurrentDrag(payload);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(DRAG_MIME, encodePayload(payload));
      e.dataTransfer.setData('text/plain', look.title);
      showDragImage(e, look, payload.docIds.length + payload.folderIds.length);
      setDragging(true);
    },
    [getPayload, look],
  );
  const onDragEnd = useCallback(() => {
    setCurrentDrag(null);
    setDragging(false);
  }, []);
  return { dragging, props: enabled ? { draggable: true, onDragStart, onDragEnd } : {} };
}

export type DropState = DropVerdict | 'files' | null;

/**
 * Props for a drop target that receives library items (moved into `targetId`) and,
 * optionally, files from the OS. `onHold` fires after hovering ~0.7s with a valid drag
 * (spring-loaded folders in the tree).
 */
export function useDropTarget(
  targetId: ID,
  ctx: DropContext | null,
  opts: { onFiles?: (files: File[]) => void; onHold?: () => void; onDropped?: () => void } = {},
) {
  const [state, setState] = useState<DropState>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const clearHold = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  };
  useEffect(() => clearHold, []);

  const evaluate = (e: DragEvent): DropState => {
    const drag = getCurrentDrag();
    if (drag) return ctx ? dropVerdict(drag, targetId, ctx) : 'ok';
    if (optsRef.current.onFiles && isFileDrag(e.dataTransfer)) return 'files';
    return null;
  };

  const onDragOver = (e: DragEvent) => {
    const v = evaluate(e);
    if (!v) return;
    e.stopPropagation();
    if (v === 'ok' || v === 'files') {
      e.preventDefault();
      e.dataTransfer.dropEffect = v === 'files' ? 'copy' : 'move';
    } else {
      e.dataTransfer.dropEffect = 'none';
    }
    if (v !== state) {
      setState(v);
      clearHold();
      if (v === 'ok' && optsRef.current.onHold) hold.current = setTimeout(() => optsRef.current.onHold?.(), 700);
    }
  };

  const onDragLeave = (e: DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    clearHold();
    setState(null);
  };

  const onDrop = (e: DragEvent) => {
    const v = evaluate(e);
    clearHold();
    setState(null);
    if (v !== 'ok' && v !== 'files') return;
    e.preventDefault();
    e.stopPropagation();
    if (v === 'files') {
      const files = Array.from(e.dataTransfer.files ?? []);
      if (files.length) optsRef.current.onFiles?.(files);
      return;
    }
    const payload = getCurrentDrag() ?? decodePayload(e.dataTransfer.getData(DRAG_MIME));
    setCurrentDrag(null);
    if (!payload) return;
    haptic(10);
    void moveItems(payload, targetId).then((moved) => moved && optsRef.current.onDropped?.());
  };

  return { state, props: { onDragOver, onDragEnter: onDragOver, onDragLeave, onDrop } };
}
