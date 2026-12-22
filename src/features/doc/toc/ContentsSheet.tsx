import { useCallback } from 'react';
import { Library } from 'lucide-react';
import { Sheet } from '@/components/ui';
import type { TocItem } from '@/doc/toc';
import { cn } from '@/lib/utils';
import { useDocUI } from '../DocUIContext';
import { scrollToElement } from '../lib/dom';
import { ReadingProgress } from './TocRail';
import { SOURCES_ID, TocList, useActiveSection } from './TocList';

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
      <Sections toc={toc} version={version} hasSources={hasSources} onJump={jump} />
    </Sheet>
  );
}

/** Its own component, so the page is only watched while the sheet is open. */
function Sections({ toc, version, hasSources, onJump }: { toc: TocItem[]; version: unknown; hasSources: boolean; onJump: (id: string) => void }) {
  const active = useActiveSection(toc, version, hasSources);
  const atSources = active === SOURCES_ID;
  return (
    <>
      <nav aria-label="Sections">
        <TocList toc={toc} active={active} onJump={onJump} size="sheet" />
      </nav>
      {hasSources && (
        <button
          type="button"
          onClick={() => onJump(SOURCES_ID)}
          aria-current={atSources ? 'location' : undefined}
          className={cn(
            'mt-1 flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-left text-[15px] transition-colors',
            atSources ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-fg-muted hover:bg-surface-2',
          )}
        >
          <Library size={17} aria-hidden />
          Sources
        </button>
      )}
    </>
  );
}
