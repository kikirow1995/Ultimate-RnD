import { useHotkeys, useIsDesktop } from '@/lib/hooks';
import type { Doc } from '@/types';
import { useDocUI } from '../DocUIContext';
import { modalOpen } from '../lib/dom';
import { printDoc } from '../lib/exporting';
import { flipFavourite } from './DocTopBar';
import { HOSTED } from '@/lib/hosted';

/**
 * Desktop shortcuts on the document page: A ask, T contents, F favourite, E edit with AI,
 * M edit Markdown, D go deeper, Esc closes the side panel. Quiet while typing or while a
 * dialog or menu is open. ⌘P / Ctrl+P prints the way the menu's Print does.
 */
export function useDocHotkeys(doc: Doc, hasToc: boolean) {
  const isDesktop = useIsDesktop();
  const ui = useDocUI();
  const live = isDesktop && !ui.editor;
  const guard = (fn: () => void) => () => {
    if (live && !modalOpen()) fn();
  };
  const canDeepen = doc.status === 'ready' && !!doc.content.trim();

  // useHotkeys reads the latest handlers on every key press, so no dependencies are needed.
  useHotkeys({
    a: guard(() => ui.togglePanel('ask')),
    t: guard(() => hasToc && ui.openSheet('contents')),
    f: guard(() => void flipFavourite(doc)),
    e: guard(() => ui.openSheet('ai-edit')),
    m: guard(() => ui.setEditor(true)),
    d: guard(() => canDeepen && ui.openSheet('deeper')),
    escape: guard(() => ui.closePanel()),
    // The browser's own print would keep the charts in their dark-theme colours on paper.
    ...(HOSTED ? {} : { 'mod+p': () => void printDoc() }),
  });
}
