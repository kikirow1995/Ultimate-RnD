import { useCallback } from 'react';
import { citationPills } from '@/doc/markdown/Citation';
import type { CitationClick } from '@/doc/markdown/context';
import { useDocUI } from '../DocUIContext';
import { isTouchLike } from '../lib/dom';
import { requestSource } from '../lib/sourceJump';

/** The numbers on the pill that starts with `n` (all of "4–6"), within its citation group. */
export function pillNumbers(n: number, group: readonly number[] | undefined): number[] {
  return (group?.length ? citationPills([...group]).find((p) => p[0] === n) : undefined) ?? [n];
}

/**
 * What a citation chip does on the document page. With a mouse the chip already peeks the
 * source on hover, so a click goes to the source in the Sources list (highlighting every
 * source on the pill); on touch screens a sheet first shows every source of the citation
 * ([2, 3] lists both), with "Show in sources" from there.
 */
export function useCitationHandler(): CitationClick {
  const { showCitation } = useDocUI();
  return useCallback<CitationClick>(
    (n, group) => {
      if (isTouchLike()) showCitation(group?.length ? group : [n]);
      else requestSource(n, pillNumbers(n, group));
    },
    [showCitation],
  );
}
