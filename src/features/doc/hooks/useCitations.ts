import { useCallback } from 'react';
import { useDocUI } from '../DocUIContext';
import { isTouchLike } from '../lib/dom';
import { requestSource } from '../lib/sourceJump';

/**
 * What a citation chip does on the document page. With a mouse the chip already peeks the
 * source on hover, so a click goes to the source in the Sources list; on touch screens a
 * sheet shows the source first, with "Show in sources" from there.
 */
export function useCitationHandler(): (n: number) => void {
  const { showCitation } = useDocUI();
  return useCallback(
    (n: number) => {
      if (isTouchLike()) showCitation(n);
      else requestSource(n);
    },
    [showCitation],
  );
}
