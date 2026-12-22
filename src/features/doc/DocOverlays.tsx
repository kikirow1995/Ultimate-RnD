/**
 * Everything that opens over the document: the Ask / Notes panel, sheets and the editor.
 * The heavier ones load on first use and then stay mounted so they animate out and reopen
 * instantly.
 */
import { lazy, Suspense } from 'react';
import type { TocItem } from '@/doc/toc';
import { useIsDesktop } from '@/lib/hooks';
import type { Doc } from '@/types';
import { useDocUI } from './DocUIContext';
import { useMountedOnce } from './hooks/useMountedOnce';
import { SidePanel } from './panel/SidePanel';
import { PanelSheets } from './panel/PanelSheets';
import { CitationSheet } from './reading/CitationSheet';
import { ExportSheet } from './reading/ExportSheet';
import { ReadingSheet } from './reading/ReadingSheet';
import { ContentsSheet } from './toc/ContentsSheet';

const AiEditSheet = lazy(() => import('./edit/AiEditSheet').then((m) => ({ default: m.AiEditSheet })));
const ManualEditor = lazy(() => import('./edit/ManualEditor').then((m) => ({ default: m.ManualEditor })));
const VersionsSheet = lazy(() => import('./versions/VersionsSheet').then((m) => ({ default: m.VersionsSheet })));
const FollowUpSheet = lazy(() => import('./deeper/FollowUpSheet').then((m) => ({ default: m.FollowUpSheet })));

/** `toc`: the headings on the page. `sections`: those in the stored text, for editing one of them. */
export function DocOverlays({ doc, toc, sections, onCitation }: { doc: Doc; toc: TocItem[]; sections: TocItem[]; onCitation: (n: number) => void }) {
  const ui = useDocUI();
  const isDesktop = useIsDesktop();
  const aiEdit = useMountedOnce(ui.sheet === 'ai-edit');
  const versions = useMountedOnce(ui.sheet === 'versions');
  const deeper = useMountedOnce(ui.sheet === 'deeper');
  const update = useMountedOnce(ui.sheet === 'update');

  return (
    <>
      {isDesktop ? <SidePanel doc={doc} onCitation={onCitation} /> : <PanelSheets doc={doc} onCitation={onCitation} />}
      <ContentsSheet toc={toc} version={doc.content} readingMinutes={doc.readingMinutes} hasSources={doc.sources.length > 0} />
      <ReadingSheet />
      <ExportSheet doc={doc} />
      <CitationSheet sources={doc.sources} />
      {aiEdit && (
        <Suspense fallback={null}>
          <AiEditSheet doc={doc} toc={sections} open={ui.sheet === 'ai-edit'} onClose={ui.closeSheet} />
        </Suspense>
      )}
      {versions && (
        <Suspense fallback={null}>
          <VersionsSheet doc={doc} open={ui.sheet === 'versions'} onClose={ui.closeSheet} />
        </Suspense>
      )}
      {deeper && (
        <Suspense fallback={null}>
          <FollowUpSheet mode="deeper" doc={doc} toc={toc} open={ui.sheet === 'deeper'} onClose={ui.closeSheet} />
        </Suspense>
      )}
      {update && (
        <Suspense fallback={null}>
          <FollowUpSheet mode="update" doc={doc} toc={toc} open={ui.sheet === 'update'} onClose={ui.closeSheet} />
        </Suspense>
      )}
      {ui.editor && (
        <Suspense fallback={null}>
          <ManualEditor doc={doc} restore={ui.editor === 'draft'} onClose={() => ui.setEditor(false)} />
        </Suspense>
      )}
    </>
  );
}
