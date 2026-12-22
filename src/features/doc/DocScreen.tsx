import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { withoutTitleHeading } from '@/doc/title';
import { extractToc } from '@/doc/toc';
import { useIsDesktop, useMediaQuery } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import type { Doc } from '@/types';
import { AtAGlance } from './body/AtAGlance';
import { DocBody } from './body/DocBody';
import { DocFooter } from './body/DocFooter';
import { DraftBanner } from './body/DraftBanner';
import { SourcesSection } from './body/SourcesSection';
import { StatusBanners } from './body/StatusBanners';
import { DocTopBar } from './chrome/DocTopBar';
import { PhoneToolbar } from './chrome/PhoneToolbar';
import { useDocHotkeys } from './chrome/useDocHotkeys';
import { DocOverlays } from './DocOverlays';
import { DocUIProvider, useDocUI } from './DocUIContext';
import { DocCoverBand, DocHeading } from './hero/DocHero';
import { useCitationHandler } from './hooks/useCitations';
import { useReadingPosition } from './hooks/useReadingPosition';
import { scrollToElement } from './lib/dom';
import { loadExporter } from './lib/exporting';
import { ReadingPills } from './reading/ReadingPills';
import { TocRail } from './toc/TocRail';

/** Width of the Ask / Notes drawer on desktop. */
export const PANEL_WIDTH = 420;

function DocLayout({ doc }: { doc: Doc }) {
  const ui = useDocUI();
  const isDesktop = useIsDesktop();
  const wide = useMediaQuery('(min-width: 1280px)');
  const huge = useMediaQuery('(min-width: 1680px)');
  // The page shows the title, so a "# Title" line at the top of the text would repeat it. Edits
  // work on the text as stored, and find their sections in its own list of headings.
  const body = useMemo(() => withoutTitleHeading(doc.content, doc.title), [doc.content, doc.title]);
  const toc = useMemo(() => extractToc(body, 'h-'), [body]);
  const sections = useMemo(() => (body === doc.content ? toc : extractToc(doc.content, 'h-').slice(1)), [body, doc.content, toc]);
  const onCitation = useCitationHandler();
  const reading = useReadingPosition(doc.id, doc.readProgress);
  useDocHotkeys(doc, toc.length > 0);

  // Warm up the exporter so Share and Export work inside the tap that asked for them.
  useEffect(() => {
    void loadExporter().catch(() => {});
  }, []);

  const drawer = isDesktop && ui.panel !== null;
  // Wide screens make room for the drawer; narrower ones let it float over the page.
  const push = drawer && wide;
  const rail = wide && toc.length >= 2 && (!drawer || huge);
  const hasSources = doc.sources.length > 0;

  return (
    <div className="doc-shift" style={{ '--doc-push': push ? `${PANEL_WIDTH}px` : '0px' } as CSSProperties}>
      <DocTopBar doc={doc} />
      <DocCoverBand doc={doc} wide={rail} />
      <div
        className={cn(
          'doc-grid mx-auto px-5 sm:px-8 lg:px-10',
          rail ? 'grid max-w-[1180px] grid-cols-[minmax(0,1fr)_216px] gap-x-12 2xl:gap-x-16' : 'max-w-[880px]',
        )}
      >
        <article aria-labelledby="doc-title" className="doc-article min-w-0 pb-[calc(var(--safe-bottom)+128px)] lg:pb-24">
          <DocHeading doc={doc} onSources={() => scrollToElement('doc-sources')} />
          <StatusBanners doc={doc} />
          <DraftBanner doc={doc} />
          <AtAGlance summary={doc.summary ?? ''} takeaways={doc.takeaways ?? []} sources={doc.sources} onCitation={onCitation} />
          <DocBody doc={doc} content={body} onCitation={onCitation} />
          <SourcesSection content={doc.content} summary={doc.summary ?? ''} takeaways={doc.takeaways ?? []} sources={doc.sources} />
          <DocFooter doc={doc} />
        </article>
        {rail && <TocRail toc={toc} version={body} readingMinutes={doc.readingMinutes} hasSources={hasSources} />}
      </div>
      {!isDesktop && <PhoneToolbar doc={doc} hasToc={toc.length > 0} />}
      <ReadingPills offer={reading.offer} onResume={reading.resume} onDismiss={reading.dismiss} />
      <DocOverlays doc={doc} toc={toc} sections={sections} onCitation={onCitation} />
    </div>
  );
}

/** A document that exists and is not in the Trash. */
export function DocScreen({ doc }: { doc: Doc }) {
  // A brand-new empty note opens straight into the editor.
  const [startInEditor] = useState(() => doc.kind === 'note' && !doc.content.trim() && Date.now() - doc.createdAt < 60_000);
  return (
    <DocUIProvider key={doc.id} initialEditor={startInEditor}>
      <DocLayout doc={doc} />
    </DocUIProvider>
  );
}
