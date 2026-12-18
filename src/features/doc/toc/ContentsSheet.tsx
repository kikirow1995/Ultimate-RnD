import { useCallback } from 'react';
import { Library } from 'lucide-react';
import { Sheet } from '@/components/ui';
import type { TocItem } from '@/doc/toc';
import { useDocUI } from '../DocUIContext';
import { scrollToElement } from '../lib/dom';
import { ReadingProgress } from './TocRail';
import { TocList } from './TocList';

/** Phones (and the T shortcut): the contents in a sheet. Tapping a section closes it and scrolls there. */
export function ContentsSheet({ toc, version, readingMinutes, hasSources }: { toc: TocItem[]; version: unknown; readingMinutes: number | undefined; hasSources: boolean }) {
  const ui = useDocUI();
  const open = ui.sheet === 'contents';

  // Let the sheet hand focus back first, then move it to the heading.
  const jump = useCallback(
    (id: string) => {
      ui.closeSheet();
      window.setTimeout(() => scrollToElement(id), 80);
    },
    [ui],
  );

  return (
    <Sheet open={open} onClose={ui.closeSheet} title="Contents" size="sm" tall={toc.length > 8} bodyClassName="px-3 sm:px-4">
      <div className="px-2 pb-3">
        <ReadingProgress readingMinutes={readingMinutes} />
      </div>
      <nav aria-label="Sections">
        <TocList toc={toc} version={version} onJump={jump} size="sheet" />
      </nav>
      {hasSources && (
        <button
          type="button"
          onClick={() => jump('doc-sources')}
          className="mt-1 flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-left text-[15px] text-fg-muted transition-colors hover:bg-surface-2"
        >
          <Library size={17} aria-hidden />
          Sources
        </button>
      )}
    </Sheet>
  );
}
