/**
 * What is open on top of the page (sheets, menus, pickers), the topmost last. They all listen
 * for keys on the window, so each has to know whether a key is meant for it: Escape closes one
 * layer at a time.
 */
import { useCallback, useEffect, useRef } from 'react';

const layers: object[] = [];

/** Put this on top while `open`. The result says whether it is (still) the topmost. */
export function useLayer(open: boolean): () => boolean {
  const me = useRef<object>({});
  useEffect(() => {
    if (!open) return;
    const layer = me.current;
    layers.push(layer);
    return () => {
      layers.splice(layers.indexOf(layer), 1);
    };
  }, [open]);
  return useCallback(() => layers.at(-1) === me.current, []);
}
